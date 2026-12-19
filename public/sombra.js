/* Temporizador de sombra.
   Lee sombra.json (del servidor y de GitHub, gana el "actualizado" más reciente,
   igual que plan.json) y va pasando por preparación → asalto → descanso → …
   enseñando en grande la cuenta atrás y la combinación que toca.
   - El tiempo se calcula contra el reloj (performance.now), no contando ticks:
     aunque el navegador frene el temporizador en segundo plano, no se desfasa.
   - Campana al empezar y al acabar cada asalto, aviso a 10 s del final,
     pitidos 3-2-1 antes de cada asalto, y la combinación dicha en voz alta.
   - Wake Lock: la pantalla no se apaga mientras corre (hay que volver a pedirlo
     si cambias de app; se hace solo al volver). Sin dependencias. */

const RAW = 'https://raw.githubusercontent.com/Ro0oman/entreno-valencia/main/public/';
const $ = id => document.getElementById(id);
const PALABRA = { 1: 'uno', 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco', 6: 'seis' };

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
  const res = await Promise.allSettled([pedir('sombra.json'), pedir(RAW + 'sombra.json')]);
  const ok = res.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!ok.length) throw new Error('sin sombra.json');
  return ok.sort((a, b) => marca(b) - marca(a))[0];
}

/* ---------- Combinaciones ---------- */
const trozos = c => String(c).split('-').map(s => s.trim()).filter(Boolean);
const numTxt = c => trozos(c).map(t => (t === 'pies' ? 'PIES' : t === 'esquiva' ? 'ESQ' : t)).join(' · ');
const nombres = c => trozos(c).map(t => cfg.golpes?.[t] || (t === 'esquiva' ? 'Esquiva' : t === 'pies' ? 'Solo pies' : t)).join(' · ');
const hablado = c => trozos(c).map(t => PALABRA[t] || t).join(', ');

function comboEn(a, seg) {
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
    $('lock').textContent = '☀ Pantalla fija';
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
    decir(`Asalto ${f.i + 1}. ${c ? hablado(c.c) : ''}${c?.tras ? '. ' + c.tras : ''}`);
    ultCombo = 0;
  } else if (f.t === 'descanso') {
    campana(3);
    const sig = ses.asaltos[f.i + 1]?.combos?.[0];
    setTimeout(() => decir(`Descanso.${sig ? ' Siguiente: ' + hablado(sig.c) : ''}`), 1300);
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
    if (k !== ultCombo && c) { ultCombo = k; pip(true); decir(hablado(c.c)); }
    if (!avisado10 && quedan <= 10 && f.dur > 20) { avisado10 = true; golpeteo(); }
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

function ponerCombo(etq, c, a) {
  $('etq').textContent = etq;
  $('num').textContent = c ? numTxt(c.c) : '';
  $('num').classList.toggle('largo', c ? trozos(c.c).length > 4 : false);
  $('nombres').textContent = c ? nombres(c.c) : '';
  $('tras').textContent = c?.tras ? `→ ${c.tras}` : '';
  $('nota').textContent = c?.nota || '';
  $('ritmo').textContent = a ? [a.peso ? `Con ${a.peso}` : 'Sin peso', a.ritmo].filter(Boolean).join(' · ') : '';
}

function pintar(quedan) {
  if (!ses) return;
  const n = ses.asaltos.length;
  const f = fases[idx];
  const estado = idx === -1 ? 'listo' : idx >= fases.length ? 'fin' : f.t;
  document.body.className = `f-${estado}` + (estado !== 'listo' && estado !== 'fin' && quedan <= 10 ? ' ultimos' : '');
  $('sub').textContent = estado === 'listo' ? `DURACIÓN TOTAL · ${n} ASALTOS` : '';
  $('foco').innerHTML = ses.foco ? `Foco de hoy: <b>${esc(ses.foco)}</b>` : '';

  if (estado === 'listo') {
    $('fase').textContent = ses.titulo.toUpperCase();
    $('reloj').textContent = mmss(total());
    $('barra').style.width = '0';
    ponerCombo('EMPIEZAS CON', ses.asaltos[0]?.combos?.[0], ses.asaltos[0]);
    if (ses.detalle) $('nota').textContent = ses.detalle;
  } else if (estado === 'fin') {
    $('fase').textContent = 'TERMINADO';
    $('reloj').textContent = '0:00';
    $('barra').style.width = '100%';
    ponerCombo('', null, null);
    $('num').textContent = '✓';
    $('nombres').textContent = `${n} asaltos · ${mmss(total())}`;
  } else {
    $('reloj').textContent = mmss(quedan);
    $('barra').style.width = `${Math.min(100, (1 - quedan / f.dur) * 100)}%`;
    if (f.t === 'asalto') {
      const a = ses.asaltos[f.i];
      $('fase').textContent = `ASALTO ${f.i + 1} / ${n}`;
      const { k, c } = comboEn(a, f.dur - quedan);
      ponerCombo(a.combos.length > 1 ? `COMBINACIÓN ${k + 1} DE ${a.combos.length}` : 'COMBINACIÓN', c, a);
    } else if (f.t === 'descanso') {
      $('fase').textContent = 'DESCANSO';
      const a = ses.asaltos[f.i + 1];
      ponerCombo(`SIGUIENTE · ASALTO ${f.i + 2}`, a?.combos?.[0], a);
    } else {
      $('fase').textContent = 'PREPÁRATE';
      ponerCombo('EMPIEZAS CON', ses.asaltos[0]?.combos?.[0], ses.asaltos[0]);
    }
  }

  $('bPlay').textContent = corriendo ? '❚❚ Pausa' : estado === 'listo' ? '▶ Empezar' : estado === 'fin' ? '↺ Otra vez' : '▶ Seguir';
  const asaltoAct = f?.t === 'asalto' ? f.i : f?.t === 'descanso' ? f.i + 0.5 : -1;
  $('lista').innerHTML = ses.asaltos.map((a, i) => {
    const cls = estado === 'fin' || i < asaltoAct ? 'hecho' : i === asaltoAct ? 'act' : '';
    const combos = (a.combos || []).map(c => numTxt(c.c)).join('  /  ');
    const t = mmss(a.dur) + (a.descanso && i < n - 1 ? ` + ${mmss(a.descanso)}` : '');
    return `<li class="${cls}"><span>${i + 1}. ${esc(combos)}${a.peso ? ` · ${esc(a.peso)}` : ''}</span><span>${t}</span></li>`;
  }).join('');
}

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
  elegir(new URLSearchParams(location.search).get('s'));
} catch {
  $('fase').textContent = 'No he podido cargar las sesiones';
}
