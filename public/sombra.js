/* Temporizador de sombra y de fisio (sombra.html?p=fisio).
   Lee sombra.json o fisio.json (del servidor y de GitHub, gana el "actualizado" más reciente,
   igual que plan.json) y va pasando por preparación → asalto → descanso → …
   enseñando en grande la cuenta atrás y la combinación que toca.
   - El tiempo se calcula contra el reloj (performance.now), no contando ticks:
     aunque el navegador frene el temporizador en segundo plano, no se desfasa.
   - Campana al empezar y al acabar cada asalto, aviso a 10 s del final,
     pitidos 3-2-1 antes de cada asalto, y la combinación dicha en voz alta.
   - Wake Lock: la pantalla no se apaga mientras corre (hay que volver a pedirlo
     si cambias de app; se hace solo al volver). Sin dependencias. */

import { leerHechos, marcarHecho } from './hechos.js';

const RAW = 'https://raw.githubusercontent.com/Ro0oman/entreno-valencia/main/public/';
const $ = id => document.getElementById(id);
const PALABRA = { 1: 'uno', 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco', 6: 'seis' };

/* p: qué archivo de sesiones. r y d: rutina y día que se marcan al terminar.
   Se quitan de la barra de direcciones para que el enlace que compartas no los lleve. */
const URLP = new URLSearchParams(location.search);
const ARCHIVO = URLP.get('p') === 'fisio' ? 'fisio.json' : 'sombra.json';
document.documentElement.dataset.p = ARCHIVO === 'fisio.json' ? 'fisio' : 'sombra';
const marcar = URLP.get('r') && URLP.get('d') ? { r: URLP.get('r'), d: URLP.get('d'), s: URLP.get('s') } : null;
let marcado = false;
if (marcar) {
  const u = new URL(location.href); u.searchParams.delete('r'); u.searchParams.delete('d');
  history.replaceState(null, '', u);
}

let cfg = null;          // sombra.json
let ses = null;          // sesión elegida
let fases = [];          // [{ t: 'prep'|'asalto'|'descanso', dur, i }]
let idx = -1;            // fase actual; -1 = sin empezar; fases.length = terminado
let fin = 0;             // performance.now() en que acaba la fase actual
let restante = 0;        // ms que quedaban al pausar
let corriendo = false;
let ultCombo = -1, ultSeg = -1, avisado10 = false;
let timer = null;

/* ---------- Carga ---------- */
const pedir = url => fetch(url, { cache: 'no-store' }).then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
const marca = p => Date.parse(p?.actualizado) || 0;
async function cargar() {
  const res = await Promise.allSettled([pedir(ARCHIVO), pedir(RAW + ARCHIVO)]);
  const ok = res.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!ok.length) throw new Error(`sin ${ARCHIVO}`);
  return ok.sort((a, b) => marca(b) - marca(a))[0];
}

/* ---------- Combinaciones ---------- */
const trozos = c => String(c).split('-').map(s => s.trim()).filter(Boolean);
const numTxt = c => trozos(c).map(t => (t === 'pies' ? 'Pies' : t === 'esquiva' ? 'esq' : t)).join('-');
const nombres = c => trozos(c).map(t => cfg.golpes?.[t] || (t === 'esquiva' ? 'Esquiva' : t === 'pies' ? 'Solo pies' : t)).join(', ').replace(/, (?=\S+)(.)/g, (m, c) => ', ' + c.toLowerCase());
const hablado = c => trozos(c).map(t => PALABRA[t] || t).join(', ');

/* Un paso de sombra es { c: "1-2" }; uno de fisio, { txt: "Derecha" } */
const grande = c => c.txt || numTxt(c.c);
const pequeno = c => (c.txt ? c.sub || '' : nombres(c.c));
const voz = c => c.dicho || c.txt || hablado(c.c);

function comboEn(a, seg) {
  if (a.tempo) {                                      // repeticiones con ritmo: sube / aguanta / baja
    const ciclo = a.tempo.reduce((s, [, d]) => s + d, 0);
    const rep = Math.max(0, Math.min(a.reps - 1, Math.floor(seg / ciclo)));
    let r = seg - rep * ciclo, j = 0;
    while (j < a.tempo.length - 1 && r >= a.tempo[j][1]) { r -= a.tempo[j][1]; j++; }
    return { k: rep * a.tempo.length + j, c: { txt: a.tempo[j][0], sub: `Repetición ${rep + 1} de ${a.reps}`, nota: a.nota } };
  }
  const cs = a.combos || [];
  if (cs.length <= 1) return { k: 0, c: cs[0] };
  const cada = a.cambio || 30;
  const k = Math.floor(seg / cada) % cs.length;
  return { k, c: cs[k] };
}

/* ---------- Sonido, vibración y voz ---------- */
let ac = null;
function audio() {
  if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (C) ac = new C(); }
  if (ac?.state === 'suspended') ac.resume();
  return ac;
}
function tono(freq, dur, cuando = 0, tipo = 'sine', vol = 0.35) {
  if (!$('oSon').checked || !audio()) return;
  const t = ac.currentTime + cuando;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = tipo; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.05);
}
const campana = (n = 1) => { for (let j = 0; j < n; j++) { tono(1320, 1.2, j * 0.4); tono(2640, 0.8, j * 0.4, 'sine', 0.12); } vibrar(n === 1 ? [300] : [200, 120, 200, 120, 200]); };
const golpeteo = () => { tono(900, 0.06, 0, 'square', 0.2); tono(900, 0.06, 0.16, 'square', 0.2); vibrar([60, 80, 60]); };
const pip = (alto = false) => tono(alto ? 1320 : 880, 0.14, 0, 'sine', 0.3);
const vibrar = p => { if ($('oSon').checked) navigator.vibrate?.(p); };

function decir(txt) {
  if (!$('oVoz').checked || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(txt);
  u.lang = 'es-ES'; u.rate = 1.05;
  const v = speechSynthesis.getVoices().find(x => x.lang?.startsWith('es'));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

/* ---------- Pantalla siempre encendida ---------- */
let lock = null;
async function bloquear() {
  if (!('wakeLock' in navigator)) { $('lock').textContent = 'Tu navegador no deja fijar la pantalla'; return; }
  try {
    lock = await navigator.wakeLock.request('screen');
    $('lock').textContent = 'Pantalla fija';
    lock.addEventListener('release', () => { lock = null; $('lock').textContent = ''; });
  } catch { $('lock').textContent = 'No se ha podido fijar la pantalla'; }
}
const soltar = () => { lock?.release(); lock = null; };
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && corriendo) { bloquear(); tick(); }
});

/* ---------- Motor ---------- */
function montarFases() {
  fases = [];
  if (ses.preparacion) fases.push({ t: 'prep', dur: ses.preparacion });
  ses.asaltos.forEach((a, i) => {
    if (a.tempo) a.dur = a.reps * a.tempo.reduce((s, [, d]) => s + d, 0);
    fases.push({ t: 'asalto', dur: a.dur, i });
    if (a.descanso && i < ses.asaltos.length - 1) fases.push({ t: 'descanso', dur: a.descanso, i });
  });
}
const total = () => fases.reduce((s, f) => s + f.dur, 0);

function entrar(silencioso = false) {
  ultCombo = -1; ultSeg = -1; avisado10 = false;
  if (idx >= fases.length) return terminar();
  const f = fases[idx];
  if (silencioso) return;
  if (f.t === 'asalto') {
    campana(1);
    const a = ses.asaltos[f.i];
    const c = a.combos?.[0];
    decir(a.tempo ? a.tempo[0][0] : a.etq ? voz(c) : `Asalto ${f.i + 1}. ${c ? voz(c) : ''}${c?.tras ? '. ' + c.tras : ''}`);
    ultCombo = 0;
  } else if (f.t === 'descanso') {
    const sa = ses.asaltos[f.i + 1], sig = sa?.combos?.[0];
    const que = sig ? voz(sig) : sa?.nombre || '';
    const esta = idx;                                 // si saltas de fase, no habla la anterior
    const corto = f.dur <= 10;                        // cambio de pierna, no descanso
    campana(corto ? 1 : 3);
    setTimeout(() => { if (corriendo && idx === esta) decir(corto ? `Cambia. ${que}` : `Descanso.${que ? ' Siguiente: ' + que : ''}`); }, corto ? 500 : 1300);
  } else if (f.t === 'prep') {
    decir('Prepárate');
  }
}

function terminar() {
  corriendo = false; clearInterval(timer); timer = null;
  idx = fases.length;
  campana(3);
  setTimeout(() => decir('Terminado. Buen trabajo.'), 1300);
  soltar();
  pintar();
  golpe($('combo'), 0.8, 500);
}

function tick() {
  if (!corriendo) return;
  let ahora = performance.now();
  // Si el navegador estuvo dormido y se han pasado varias fases, se recuperan sin sonar todas.
  while (idx < fases.length && ahora >= fin) {
    idx++;
    if (idx >= fases.length) return terminar();
    fin += fases[idx].dur * 1000;
    entrar(ahora >= fin);
  }
  const f = fases[idx];
  const quedan = (fin - ahora) / 1000;
  const seg = Math.ceil(quedan);

  if (f.t === 'asalto') {
    const a = ses.asaltos[f.i];
    const { k, c } = comboEn(a, f.dur - quedan);
    if (k !== ultCombo && c) { ultCombo = k; if (!a.tempo) pip(true); decir(voz(c)); }
    if (!a.tempo && !avisado10 && quedan <= 10 && f.dur > 20) { avisado10 = true; golpeteo(); }
  } else if (seg !== ultSeg && seg <= 3 && seg >= 1) {
    pip(false);                                       // 3-2-1 antes del asalto
  }
  ultSeg = seg;
  pintar(quedan);
}

function arrancar() {
  audio(); decir('');                                 // desbloquea audio y voz con el toque
  if (idx >= fases.length) { idx = -1; }
  if (idx === -1) {
    idx = 0; fin = performance.now() + fases[0].dur * 1000; entrar();
  } else {
    fin = performance.now() + restante;
  }
  corriendo = true;
  bloquear();
  clearInterval(timer); timer = setInterval(tick, 200);
  tick();
}
function pausar() {
  restante = Math.max(0, fin - performance.now());
  corriendo = false; clearInterval(timer); timer = null;
  window.speechSynthesis?.cancel();
  pintar(restante / 1000);
}
function saltar() {
  if (idx === -1) return arrancar();
  if (idx >= fases.length) return;
  idx++;
  if (idx >= fases.length) return terminar();
  const dur = fases[idx].dur * 1000;
  fin = performance.now() + dur; restante = dur;
  entrar();
  if (corriendo) tick(); else pintar(fases[idx].dur);
}
function reiniciar() {
  corriendo = false; clearInterval(timer); timer = null;
  window.speechSynthesis?.cancel(); soltar();
  idx = -1; restante = 0;
  pintar();
}

/* ---------- Pintar ---------- */
const mmss = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Movimiento del temporizador: el combo da un golpe al cambiar y el reloj late en los
   últimos 10 s. Nada si el sistema pide reducir movimiento. */
const QUIETO = window.matchMedia('(prefers-reduced-motion:reduce)');
const golpe = (el, desde, ms) => { if (!QUIETO.matches) el.animate([{ transform: `scale(${desde})` }, { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.2,.8,.2,1)' }); };
let ultReloj = '';

function ponerCombo(etq, c, a) {
  const nuevo = (c ? grande(c) : '') + etq;
  if (corriendo && $('num').dataset.k !== nuevo) golpe($('combo'), 0.94, 320);
  $('num').dataset.k = nuevo;
  $('etq').textContent = etq;
  $('num').textContent = c ? grande(c) : '';
  $('num').classList.toggle('largo', c?.c ? trozos(c.c).length > 4 : false);
  $('num').classList.toggle('palabra', !!c?.txt);
  $('nombres').textContent = c ? pequeno(c) : '';
  $('tras').textContent = c?.tras ? `Después, ${c.tras.charAt(0).toLowerCase()}${c.tras.slice(1)}` : '';
  $('nota').textContent = c?.nota || '';
  $('ritmo').textContent = a ? [a.peso ? `Con ${a.peso}` : a.etq ? '' : 'Sin peso', a.ritmo].filter(Boolean).join('. ') : '';
}

const primero = a => (a?.tempo ? { txt: a.nombre, sub: `${a.reps} repeticiones: ${a.tempo.map(([n, d]) => `${n.toLowerCase()} ${d} s`).join(', ')}`, nota: a.nota } : a?.combos?.[0]);
function pintar(quedan) {
  if (!ses) return;
  const n = ses.asaltos.length;
  const f = fases[idx];
  const estado = idx === -1 ? 'listo' : idx >= fases.length ? 'fin' : f.t;
  document.body.className = `f-${estado}` + (estado !== 'listo' && estado !== 'fin' && quedan <= 10 ? ' ultimos' : '');
  $('sub').textContent = estado === 'listo' ? `En total, ${ses.cuenta || `${n} asaltos`}` : '';
  $('foco').innerHTML = ses.foco ? `Foco de hoy: <b>${esc(ses.foco)}</b>` : '';

  if (estado === 'listo') {
    $('fase').textContent = ses.titulo;
    $('reloj').textContent = mmss(total());
    $('barra').style.width = '0';
    ponerCombo('Empiezas con', primero(ses.asaltos[0]), ses.asaltos[0]);
    if (ses.detalle) $('nota').textContent = ses.detalle;
  } else if (estado === 'fin') {
    $('fase').textContent = 'Terminado';
    $('reloj').textContent = '0:00';
    $('barra').style.width = '100%';
    ponerCombo('', null, null);
    $('num').textContent = '✓';
    $('nombres').textContent = `${ses.cuenta ? ses.titulo : `${n} asaltos`}, ${mmss(total())}`;
  } else {
    $('reloj').textContent = mmss(quedan);
    $('barra').style.width = `${Math.min(100, (1 - quedan / f.dur) * 100)}%`;
    if (f.t === 'asalto') {
      const a = ses.asaltos[f.i];
      $('fase').textContent = a.etq || `Asalto ${f.i + 1} de ${n}`;
      const { k, c } = comboEn(a, f.dur - quedan);
      ponerCombo(a.etq ? '' : a.combos.length > 1 ? `Combinación ${k + 1} de ${a.combos.length}` : '', c, a);
    } else if (f.t === 'descanso') {
      $('fase').textContent = f.dur <= 10 ? 'Cambia' : 'Descanso';
      const a = ses.asaltos[f.i + 1];
      ponerCombo(`Después, ${a?.etq || `asalto ${f.i + 2}`}`, primero(a), a);
    } else {
      $('fase').textContent = 'Prepárate';
      ponerCombo('Empiezas con', primero(ses.asaltos[0]), ses.asaltos[0]);
    }
  }

  $('reloj').classList.toggle('cinco', $('reloj').textContent.length > 4);
  const reloj = $('reloj').textContent;
  if (corriendo && reloj !== ultReloj && document.body.classList.contains('ultimos')) golpe($('reloj'), 1.05, 400);
  ultReloj = reloj;
  pintarHecho(estado);
  $('bCorr').hidden = !cfg.correcciones || corriendo;   // con el tiempo en marcha no estorba
  $('bPlay').textContent = corriendo ? 'Pausar' : estado === 'listo' ? 'Empezar' : estado === 'fin' ? 'Otra vez' : 'Seguir';
  const asaltoAct = f?.t === 'asalto' ? f.i : f?.t === 'descanso' ? f.i + 0.5 : -1;
  $('lista').innerHTML = ses.asaltos.map((a, i) => {
    const cls = estado === 'fin' || i < asaltoAct ? 'hecho' : i === asaltoAct ? 'act' : '';
    const combos = a.tempo ? `${a.nombre} × ${a.reps}` : (a.combos || []).map(grande).join('  /  ');
    const t = mmss(a.dur) + (a.descanso && i < n - 1 ? ` + ${mmss(a.descanso)}` : '');
    return `<li class="${cls}"><span>${i + 1}. ${esc(combos)}${a.peso ? `, ${esc(a.peso)}` : ''}</span><span>${t}</span></li>`;
  }).join('');
}

/* ---------- Qué corregir: críticas del último vídeo ("correcciones" en sombra.json) ---------- */
function montarCorrecciones() {
  const k = cfg.correcciones;
  if (!k) return;
  const dia = new Date(`${k.fecha}T12:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
  const p = k.primero;
  $('dCorr').innerHTML = `
    <header><h2 id="corrTit">Qué corregir</h2><p>De tus vídeos del ${esc(dia)}</p></header>
    <div class="corr-cuerpo" tabindex="0">
      ${p ? `<section class="corr-1"><h3>Lo primero: ${esc(p.titulo)}</h3><p>${esc(p.texto)}</p>${p.ejercicio ? `<p><b>Ejercicio:</b> ${esc(p.ejercicio)}</p>` : ''}</section>` : ''}
      ${(k.puntos || []).map(x => `<section class="corr-p"><h3>${esc(x.c)}</h3><ul>${x.haz.map(t => `<li>${esc(t)}</li>`).join('')}</ul></section>`).join('')}
      ${k.bien ? `<p class="corr-pie"><b>Ya te sale bien:</b> ${esc(k.bien)}</p>` : ''}
      ${k.antes ? `<p class="corr-pie"><b>Antes de empezar:</b> ${esc(k.antes)}</p>` : ''}
    </div>
    <form method="dialog"><button class="corr-ok" autofocus>Entendido</button></form>`;
  $('bCorr').addEventListener('click', () => $('dCorr').showModal());
  $('dCorr').addEventListener('click', e => { if (e.target === $('dCorr')) $('dCorr').close(); });   // toque fuera
}

/* ---------- Check al terminar ---------- */
function pintarHecho(estado) {
  const b = $('bHecho');
  // Solo al acabar, y solo si es la sesión que tocaba (no otra elegida en la lista)
  b.hidden = !(marcar && estado === 'fin' && cfg.sesiones[marcar.s] === ses);
  b.disabled = marcado;
  b.textContent = marcado ? 'Hecho' : 'Marcar como hecho';
}
$('bHecho').addEventListener('click', async () => {
  $('bHecho').disabled = true;
  const r = await marcarHecho(marcar.d, marcar.r, true);
  if (r) marcado = true;
  pintar();
});
if (marcar) leerHechos().then(h => { marcado = !!h[marcar.d]?.[marcar.r]; }).catch(() => {});

/* ---------- Arranque ---------- */
function elegir(id) {
  reiniciar();
  ses = cfg.sesiones[id] || cfg.sesiones[cfg.porDefecto] || Object.values(cfg.sesiones)[0];
  $('sel').value = Object.keys(cfg.sesiones).find(k => cfg.sesiones[k] === ses);
  montarFases();
  pintar();
}

$('bPlay').addEventListener('click', () => (corriendo ? pausar() : arrancar()));
$('bSalto').addEventListener('click', saltar);
$('bReset').addEventListener('click', reiniciar);
$('sel').addEventListener('change', e => {
  const u = new URL(location.href); u.searchParams.set('s', e.target.value);
  history.replaceState(null, '', u);
  elegir(e.target.value);
});

try {
  cfg = await cargar();
  $('sel').innerHTML = Object.entries(cfg.sesiones).map(([k, s]) => `<option value="${esc(k)}">${esc(s.titulo)}</option>`).join('');
  montarCorrecciones();
  elegir(new URLSearchParams(location.search).get('s'));
} catch {
  $('fase').textContent = 'No he podido cargar las sesiones';
}
