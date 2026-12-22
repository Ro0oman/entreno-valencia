/* Calendario de entreno + datos.
   Lee plan.json y datos.json del propio servidor y de GitHub (raw) a la vez y
   se queda con la copia más reciente de cada uno ("actualizado"): así un push
   se ve en minutos aunque Coolify tarde en redesplegar. Sin dependencias. */

import { barrasApiladas, lineas } from './graficos.js?v=3';
import { leerHechos, marcarHecho } from './hechos.js';

const RAW = 'https://raw.githubusercontent.com/Ro0oman/entreno-valencia/main/public/';
const TZ = 'Europe/Madrid';

const CLAVES = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const INI = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const TIPOS = {
  carrera:  { lbl: 'Correr' },
  boxeo:    { lbl: 'Boxeo' },
  fuerza:   { lbl: 'Fuerza' },
  bici:     { lbl: 'Bici' },
  flexible: { lbl: 'Libre' },
  descanso: { lbl: 'Libre' },
  objetivo: { lbl: 'Carrera' },
  paseo:    { lbl: 'Paseo' },
  fisio:    { lbl: 'Fisio' },
  otro:     { lbl: 'Otro' }
};
/* Deportes que cuentan en las gráficas. Orden fijo = orden de apilado y de
   colores (paleta validada: azul, naranja, aguamarina, amarillo). */
const DEPORTES = [
  { clave: 'carrera', nombre: 'Correr', color: '#79aeff' },
  { clave: 'boxeo',   nombre: 'Boxeo',  color: '#ff7f50' },
  { clave: 'bici',    nombre: 'Bici',   color: '#3fc48d' },
  { clave: 'fuerza',  nombre: 'Fuerza', color: '#ffd447' }
];
const ENTRENO = new Set(DEPORTES.map(d => d.clave));
const PULSO_FACIL = [145, 162];

const tipo = t => (TIPOS[t] ? t : 'otro');
const lblDe = s => (tipo(s.tipo) === 'objetivo' ? (s.corto || TIPOS.objetivo.lbl) : TIPOS[tipo(s.tipo)].lbl);

/* ---------- Fechas: 'YYYY-MM-DD' y aritmética en UTC ---------- */
const fmtMadrid = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
const hoyISO = () => fmtMadrid.format(new Date());
const fechaDe = iso => fmtMadrid.format(new Date(iso));
const aFecha = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const aISO = f => f.toISOString().slice(0, 10);
const sumar = (iso, n) => { const f = aFecha(iso); f.setUTCDate(f.getUTCDate() + n); return aISO(f); };
const diaSem = iso => (aFecha(iso).getUTCDay() + 6) % 7; // 0 = lunes
const lunesDe = iso => sumar(iso, -diaSem(iso));
const entre = (a, b) => Math.round((aFecha(b) - aFecha(a)) / 864e5);
const numDia = iso => aFecha(iso).getUTCDate();
const corta = iso => `${numDia(iso)} ${MES3[aFecha(iso).getUTCMonth()]}`;
const largo = iso => `${DIAS[diaSem(iso)]} ${corta(iso)}`;
const diaN = iso => Math.round(aFecha(iso) / 864e5);            // para ejes X
const deDiaN = n => aISO(new Date(n * 864e5));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- Formatos ---------- */
const num = (v, dec = 1) => v.toLocaleString('es-ES', { maximumFractionDigits: dec, minimumFractionDigits: 0 });
const mmss = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`; };
const dur = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`; };
const hm = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}'`; };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);

/* ---------- Movimiento ----------
   Solo se anima lo que provoca Roman (cambiar de pestaña, de día, marcar…), nunca el
   refresco automático. transicion(tipo, fn) hace el cambio dentro de una View Transition;
   el tipo va en <html data-vt> y el CSS decide cómo se mueve. Sin soporte, o con
   "reducir movimiento", el cambio es inmediato. Lo que dependa del DOM nuevo va dentro de fn. */
const QUIETO = window.matchMedia('(prefers-reduced-motion:reduce)');
let vtViva = null;
function transicion(tipo, fn) {
  if (QUIETO.matches || !document.startViewTransition) { fn(); return; }
  document.documentElement.dataset.vt = tipo;
  const t = document.startViewTransition(fn);
  vtViva = t;
  t.ready.catch(() => {});                       // se salta si llega otra encima: no pasa nada
  t.finished.catch(() => {}).finally(() => { if (vtViva === t) delete document.documentElement.dataset.vt; });
}
let recien = null;          // { dia, id } del check que se acaba de marcar: dibuja su ✓

let plan = null;
let datos = null;
let hechos = {};            // checks de fisio y sombra: { fecha: { rutina: cuándo } }
let actsPorDia = new Map();
let fechaDatos = null;      // día (Madrid) de la última importación
let hoy = hoyISO();
let mesVista = hoy.slice(0, 7);
let sel = hoy;              // día elegido en la pestaña Hoy

/* ---------- Carga ---------- */
async function pedir(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
const marca = p => Date.parse(p?.actualizado) || 0;
async function cargar(nombre) {
  const res = await Promise.allSettled([pedir(nombre), pedir(RAW + nombre)]);
  const buenos = res.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!buenos.length) throw new Error(`sin ${nombre}`);
  return buenos.sort((a, b) => marca(b) - marca(a))[0];
}

/* Actividades por día. Las sesiones de Hevy que coinciden en hora con una de
   COROS se funden con ella (COROS pone el pulso, Hevy el nombre y las series). */
function prepararDatos() {
  actsPorDia = new Map();
  fechaDatos = datos?.actualizado ? fechaDe(datos.actualizado) : null;
  if (!datos) return;
  const acts = (datos.actividades || []).map(a => ({ ...a }));
  for (const h of datos.hevy || []) {
    const par = acts.find(a => a.tipo === 'fuerza' && a.inicio && a.fin && h.inicio < a.fin + 900 && h.fin > a.inicio - 900);
    if (par) Object.assign(par, { titulo: h.titulo, series: h.series });
    else acts.push({ id: h.id, fecha: h.fecha, inicio: h.inicio, fin: h.fin, tipo: 'fuerza', titulo: h.titulo, duracion_s: h.fin - h.inicio, series: h.series });
  }
  for (const a of acts) {
    if ((a.duracion_s || 0) < 300) continue; // trozos sueltos de reloj
    if (!actsPorDia.has(a.fecha)) actsPorDia.set(a.fecha, []);
    actsPorDia.get(a.fecha).push(a);
  }
  for (const l of actsPorDia.values()) l.sort((a, b) => (a.inicio || 0) - (b.inicio || 0));
}

const tituloDe = a => a.titulo || a.nombre || TIPOS[tipo(a.tipo)].lbl;
function datoDe(a) {
  const p = [];
  if (a.distancia_km && a.tipo !== 'fuerza') p.push(`${num(a.distancia_km, a.distancia_km < 10 ? 2 : 1)} km`);
  if (a.duracion_s) p.push(dur(a.duracion_s));
  if (a.tipo === 'carrera' && a.ritmo_s_km) p.push(`${mmss(a.ritmo_s_km)}/km`);
  if (a.series) p.push(`${a.series} series`);
  if (a.fc_media) p.push(`${a.fc_media} ppm`);
  return p.join(' · ');
}

/* ---------- Qué toca un día y qué se hizo ----------
   1) plan.dias[fecha].sesiones manda; si no, la semana tipo (dentro del plan).
   2) Cada sesión se cruza con lo registrado ese día: si hay una actividad del
      mismo tipo, queda hecha. Lo que no encaja con nada sale como "además".
   3) "Sin registro" solo se dice de días que la última importación ya cubre. */
const enPlan = iso => !!plan.inicio && iso >= plan.inicio && (!plan.fin || iso <= plan.fin);
/* Sesiones que se repiten (isométricos, sombra…) se escriben una vez en
   plan.rutinas y cada día solo dice { "rutina": "id" } (+ lo que cambie). */
const conRutina = s => (s.rutina && plan.rutinas?.[s.rutina] ? { ...plan.rutinas[s.rutina], ...s } : s);
function dia(iso) {
  const d = plan.dias?.[iso] || {};
  let base, origen;
  if (Array.isArray(d.sesiones)) { base = d.sesiones.map(conRutina); origen = 'dia'; }
  else if (enPlan(iso)) { base = (plan.semanaTipo?.[CLAVES[diaSem(iso)]] || []).map(conRutina); origen = 'semana'; }
  else { base = []; origen = 'nada'; }

  const acts = actsPorDia.get(iso) || [];
  const usadas = new Set();
  const cubierto = !!fechaDatos && iso < fechaDatos;
  const sesiones = base.map((s0, i) => {
    const s = { ...s0, i };
    const t = tipo(s.tipo);
    if (!s.estado && s.rutina && hechos[iso]?.[s.rutina]) { s.estado = 'hecho'; s.check = true; }
    if (s.estado || t === 'descanso') return s;
    const encaja = a => (t === 'objetivo' ? a.tipo === 'carrera'
      : t === 'flexible' ? ENTRENO.has(a.tipo) && a.tipo !== 'boxeo'
      : a.tipo === t);
    const a = acts.find(x => !usadas.has(x) && encaja(x));
    if (a) { usadas.add(a); s.estado = 'hecho'; s.dato = datoDe(a); }
    // Fisio y "otro" no salen en el reloj: nunca se marcan como "Sin registro"
    else if (cubierto && iso < hoy && !['flexible', 'fisio', 'otro'].includes(t) && !s.provisional) s.falta = true;
    return s;
  });
  const extras = acts.filter(a => !usadas.has(a));
  return { iso, sesiones, extras, nota: d.nota, registro: d.registro, origen, cerrado: estaCerrado(iso) };
}
/* Días con el gimnasio de boxeo cerrado: plan.cerrado.dias */
const estaCerrado = iso => (plan.cerrado?.dias || []).includes(iso);
const resumen = info => {
  const t = info.sesiones.map(s => s.titulo || lblDe(s)).concat(info.extras.map(tituloDe));
  return t.length ? t.join(', ') : 'nada';
};
/* Lo que cuenta en la tira y el mes. Fisio y sombra solo salen si no hay otra cosa.
   Lo diario lleva "calendario": false y no ocupa casilla. */
const claseDe = s => (s.sombra ? 'boxeo' : tipo(s.tipo));
const SECUND = ['fisio', 'otro'];
function marcasDia(info) {
  const hechas = [...new Set(info.sesiones.filter(s => s.estado === 'hecho' && !SECUND.includes(tipo(s.tipo))).map(s => tipo(s.tipo))
    .concat(info.extras.filter(a => ENTRENO.has(a.tipo)).map(a => a.tipo)))];
  if (hechas.length) return { hechas, lbl: TIPOS[hechas[0]].lbl, largo: cap(hechas.map(t => TIPOS[t].lbl.toLowerCase()).join(' y ')) };
  const p = principal(info);
  if (!p) return { hechas };
  return { hechas, largo: [p.titulo || lblDe(p), p.hora].filter(Boolean).join(', '), plan: claseDe(p), falta: p.falta, prov: p.provisional && !p.opcional,
    lbl: SECUND.includes(tipo(p.tipo)) ? (p.sombra ? 'Sombra' : TIPOS.fisio.lbl) : lblDe(p) };
}
const principal = info => info.sesiones.find(s => !SECUND.includes(tipo(s.tipo))) || info.sesiones[0];

/* ---------- Piezas ---------- */
const params = p => new URLSearchParams(p).toString();
const SVG_OK = '<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="3.5"><path pathLength="1" d="M4 12.5l5.5 5.5L20 6.5"/></svg>';
const marcable = (s, iso) => !!s.rutina && iso <= hoy;
function urlTimer(s, iso) {
  const pg = s.timer ? { p: 'fisio', s: s.timer } : s.sombra ? { s: s.sombra } : null;
  // r y d: qué rutina y qué día marcar al terminar. Solo si ese día se puede marcar.
  return pg && `sombra.html?${esc(params({ ...pg, ...(marcable(s, iso) && s.estado !== 'hecho' ? { r: s.rutina, d: iso } : {}) }))}`;
}
/* Mismo nombre en el bloque grande y en la fila: al marcarla, una se convierte en la otra */
const vtDe = s => (s.i === undefined ? '' : ` style="--vt:ses-${s.i}"`);
/* El bloque grande: lo siguiente que toca (o lo principal, en otro día) */
function htmlGrande(s, iso) {
  const url = urlTimer(s, iso), check = marcable(s, iso) && !s.estado;
  const lado = s.estado === 'hecho' ? 'Hecho' : s.falta ? 'Sin registro' : s.parado ? 'Parado' : s.hora || (s.pulso ? `${s.pulso} ppm` : '');
  const etq = s.opcional ? 'Opcional' : s.provisional ? 'Provisional' : '';
  return `<section class="grande t-${claseDe(s)}"${vtDe(s)}>
    <div class="g-cab"><h2>${esc(s.titulo || lblDe(s))}</h2>${lado ? `<strong>${esc(lado)}</strong>` : ''}</div>
    ${etq ? `<p>${etq}</p>` : ''}
    ${s.dato ? `<p>${esc(s.dato)}</p>` : ''}
    ${htmlDetalle(s)}
    ${url || check ? `<div class="g-bot">${url ? `<a class="btn-emp" href="${url}">Empezar</a>` : ''}${check ? `<button type="button" class="btn-ya" data-check="${esc(s.rutina)}" data-dia="${iso}" data-hecho="1">Ya hecho</button>` : ''}</div>` : ''}
  </section>`;
}
/* Fila del resto de sesiones: se abre para ver el detalle */
function htmlFila(s, iso, registro) {
  const hecho = s.estado === 'hecho';
  const corto = hecho ? s.dato || 'Hecho' : s.estado === 'saltado' ? 'Saltado' : s.falta ? 'Sin registro'
    : s.parado ? registro || 'Parado' : [s.hora, s.opcional ? 'Opcional' : s.provisional ? 'Provisional' : '', s.resumen || (s.pulso ? `${s.pulso} ppm` : s.detalle)].filter(Boolean).join('. ');
  const url = urlTimer(s, iso);
  const det = (s.detalle ? `<p>${esc(s.detalle)}</p>` : '') + (s.bloques || []).map(htmlBloque).join('') + (url ? `<a class="btn-emp" href="${url}">Empezar</a>` : '');
  const tit = s.titulo || lblDe(s);
  const cab = `<span class="f-t"><b>${esc(tit)}</b><span>${esc(corto)}</span></span>`;
  const puede = marcable(s, iso) && (!s.estado || s.check);
  const chk = puede ? `<button type="button" class="chk${hecho ? ' on' : ''}" aria-pressed="${hecho}" aria-label="${esc((hecho ? 'Quitar check: ' : 'Marcar como hecho: ') + tit)}" data-check="${esc(s.rutina)}" data-dia="${iso}" data-hecho="${hecho ? 0 : 1}">${SVG_OK}</button>`
    : hecho ? `<span class="chk on fijo">${SVG_OK}</span>` : '';
  const nueva = recien && recien.dia === iso && recien.id === s.rutina ? ' recien' : '';
  return `<div class="fila t-${claseDe(s)}${nueva}"${vtDe(s)}><i class="punto" aria-hidden="true"></i>
    ${det ? `<details><summary>${cab}</summary><div class="f-det">${det}</div></details>` : cab}${chk}</div>`;
}
const deActividad = a => ({ tipo: a.tipo, titulo: tituloDe(a), estado: 'hecho', dato: datoDe(a) });

/* Con "resumen", se ve solo esa línea y el detalle y los bloques quedan
   plegados en "Cómo se hace": así lo que se repite cada día no ocupa media pantalla. */
function htmlDetalle(s) {
  const det = s.detalle ? `<p>${esc(s.detalle)}</p>` : '';
  const blq = (s.bloques || []).map(htmlBloque).join('');
  if (!s.resumen) return det + blq;
  return `<p>${esc(s.resumen)}</p>` +
    (det || blq ? `<details class="como"><summary>Cómo se hace</summary>${det}${blq}</details>` : '');
}
/* Lista de ejercicios: { titulo, items: ["texto" | ["texto", "cantidad"]] } */
function htmlBloque(b) {
  const fila = i => Array.isArray(i)
    ? `<li><span>${esc(i[0])}</span>${i[1] ? `<span class="blq-n">${esc(i[1])}</span>` : ''}</li>`
    : `<li><span>${esc(i)}</span></li>`;
  return `<div class="blq">
    ${b.titulo ? `<p class="blq-t">${esc(b.titulo)}</p>` : ''}
    <ul class="blq-l">${(b.items || []).map(fila).join('')}</ul>
  </div>`;
}
/* Un día entero. Hoy, el bloque grande es lo siguiente por hacer: primero el fisio
   (va antes de entrenar), luego la sesión y al final lo opcional. Otro día, lo principal. */
const cerrada = s => !!(s.estado || s.parado || s.falta) || tipo(s.tipo) === 'descanso';
const turno = s => (tipo(s.tipo) === 'fisio' ? 0 : s.opcional ? 2 : 1);
function htmlDia(info) {
  const { iso } = info, esHoy = iso === hoy;
  const todas = info.sesiones.concat(info.extras.map(deActividad));
  let g = null, linea = '', html = '';
  if (esHoy) {
    const pend = info.sesiones.filter(s => !cerrada(s)).sort((a, b) => turno(a) - turno(b));
    const debe = pend.filter(s => !s.opcional).length;
    g = pend[0];
    if (debe) linea = debe === 1 ? 'Te queda una cosa por hacer.' : `Te quedan ${debe} cosas por hacer.`;
    else if (g) linea = 'Lo importante ya está. Queda algo opcional.';
    else if (todas.some(s => s.estado === 'hecho')) html = '<section class="grande t-listo"><div class="g-cab"><h2>Hoy ya está</h2></div><p>No te queda nada por hacer.</p></section>';
  }
  if (!g && !html) g = principal(info) || todas[0];
  if (info.cerrado) linea = [linea, `${plan.cerrado?.titulo || 'Gimnasio cerrado'}. ${esHoy ? plan.cerrado?.texto || '' : 'No hay boxeo.'}`].filter(Boolean).join(' ');
  const resto = todas.filter(s => s !== g).sort((a, b) => cerrada(a) - cerrada(b) || turno(a) - turno(b));
  if (g) html = htmlGrande(g, iso);
  if (!todas.length) html = `<section class="grande t-nada"><div class="g-cab"><h2>${info.origen === 'nada' ? 'Nada registrado' : 'Nada programado'}</h2></div></section>`;
  const parado = resto.some(s => s.parado);
  return (linea ? `<p class="linea">${esc(linea)}</p>` : '') + html +
    (resto.length ? `<div class="filas">${resto.map(s => htmlFila(s, iso, info.registro)).join('')}</div>` : '') +
    (info.nota ? `<p class="nota">${esc(info.nota)}</p>` : '') +
    (info.registro && !parado ? `<p class="nota"><b>Lo que contaste:</b> ${esc(info.registro)}</p>` : '');
}

/* ============================================================
   VISTA PLAN
   ============================================================ */
/* Cuenta atrás a la próxima carrera. Al tocarla, lleva a Carreras. */
function pintarCuenta() {
  const el = $('cuenta');
  const o = (plan.objetivos || []).filter(x => x.fecha >= hoy && !x.sinCuenta).sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
  el.hidden = !o;
  if (!o) return;
  const n = entre(hoy, o.fecha);
  el.dataset.fecha = o.fecha;
  const nom = o.nombreCorto || o.nombre;
  el.innerHTML = `<span class="c-n">${n || 'Hoy'}</span>
    <span class="c-t"><b>${n ? `${n === 1 ? 'día' : 'días'} para el ${esc(nom)}` : esc(nom)}</b><span>${esc([cap(largo(o.fecha)), o.hora].filter(Boolean).join(', '))}</span></span>
    <span class="c-f" aria-hidden="true">›</span>`;
  el.setAttribute('aria-label', `${n ? `${n} ${n === 1 ? 'día' : 'días'} para` : 'Hoy,'} ${nom}. Ver carreras`);
}
function pintarHoy() {
  const esHoy = sel === hoy, l = lunesDe(sel);
  $('hoyTit').textContent = `${esHoy ? 'Hoy, ' + DIAS[diaSem(sel)] : cap(DIAS[diaSem(sel)])} ${sel.slice(0, 7) === hoy.slice(0, 7) ? numDia(sel) : corta(sel)}`;
  $('volverHoy').hidden = esHoy;
  $('tira').innerHTML = Array.from({ length: 7 }, (_, i) => {
    const iso = sumar(l, i), info = dia(iso), m = marcasDia(info);
    return `<button type="button" class="td${iso === hoy ? ' es-hoy' : ''}" data-sel="${iso}" aria-pressed="${iso === sel}" aria-label="${esc(cap(largo(iso)))}${info.cerrado ? ', gimnasio cerrado' : ''}: ${esc(resumen(info))}">
      <span>${INI[i]}</span><b>${numDia(iso)}</b><i class="t-${m.hechas[0] || m.plan || 'nada'}"></i></button>`;
  }).join('');
  let h = htmlDia(dia(sel));
  if (esHoy) {
    const man = sumar(hoy, 1), info = dia(man), p = principal(info);
    h += `<button type="button" class="manana" data-sel="${man}"><span>Mañana</span><b>${esc(p ? [p.titulo || lblDe(p), p.hora].filter(Boolean).join(', ') : 'Nada programado')}</b></button>`;
    if (plan.aviso) h += `<p class="nota">${esc(plan.aviso)}</p>`;
    // En pantallas anchas hay sitio para mañana entero, en vez del botón
    h += `<section class="manana-pc"><h2>Mañana, ${DIAS[diaSem(man)]} ${numDia(man)}</h2>${htmlDia(info)}</section>`;
  }
  $('dia').innerHTML = h;
}
const irDia = (iso, fn) => transicion(iso > sel ? 'dia-sig' : 'dia-ant', () => { sel = iso; pintarHoy(); fn?.(); });
$('volverHoy').addEventListener('click', () => irDia(hoy));
document.addEventListener('click', e => {
  const b = e.target.closest('[data-sel]');
  if (!b) return;
  if (b.dataset.sel === sel) return;
  const arriba = b.classList.contains('manana');
  irDia(b.dataset.sel, () => {
    if (arriba) window.scrollTo({ top: 0, behavior: 'instant' });
    else document.querySelector(`.td[data-sel="${sel}"]`)?.focus();
  });
});

/* "24, 25, 26, 27, 31" → "del 24 al 27 y el 31" */
function rangos(ns) {
  const t = [];
  for (const n of ns) { const u = t[t.length - 1]; if (u && u[1] === n - 1) u[1] = n; else t.push([n, n]); }
  const x = t.map(([a, b]) => (a === b ? `el ${a}` : `del ${a} al ${b}`));
  return x.length > 1 ? `${x.slice(0, -1).join(', ')} y ${x[x.length - 1]}` : x[0];
}
function pintarMes() {
  const [y, m] = mesVista.split('-').map(Number);
  $('hMes').textContent = cap(MESES[m - 1]) + (String(y) !== hoy.slice(0, 4) ? ` ${y}` : '');
  const ini = `${mesVista}-01`, nd = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let html = INI.map(x => `<span class="mh" aria-hidden="true">${x}</span>`).join('') + '<span></span>'.repeat(diaSem(ini));
  const cerr = [];
  for (let d = 1; d <= nd; d++) {
    const iso = sumar(ini, d - 1), info = dia(iso), k = marcasDia(info);
    if (info.cerrado) cerr.push(d);
    const cls = ['md', iso === hoy ? 'es-hoy' : k.hechas.length ? `hecho t-${k.hechas[0]}` : k.plan ? `plan t-${k.plan}` : '', k.falta ? 'falta' : '', k.prov ? 'prov' : ''].filter(Boolean).join(' ');
    const dos = iso !== hoy && k.hechas[1] ? ` style="--c2:var(--${k.hechas[1]})"` : '';
    html += `<button type="button" class="${cls}${dos ? ' dos' : ''}"${dos} data-iso="${iso}" aria-label="${esc(cap(largo(iso)))}${info.cerrado ? ', gimnasio cerrado' : ''}: ${esc(resumen(info))}"><b>${d}</b><span class="m-c">${esc(iso === hoy ? 'Hoy' : k.lbl || '')}</span><span class="m-l">${esc(iso === hoy ? 'Hoy' : k.largo || '')}</span></button>`;
  }
  $('mes').innerHTML = html;
  $('mesTxt').textContent = 'Relleno, hecho. Con borde, previsto.' + (cerr.length ? ` Gimnasio cerrado ${rangos(cerr)}.` : '');
}
function pintarObjetivos() {
  const lista = (plan.objetivos || []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
  $('objetivos').innerHTML = lista.map(o => {
    const n = entre(hoy, o.fecha);
    const cls = ['obj', n < 0 ? 'pasado' : '', o.estado === 'por decidir' ? 'dudosa' : ''].filter(Boolean).join(' ');
    const cifra = n < 0 ? '✓' : n === 0 ? 'Hoy' : String(n);
    const sub = n > 0 ? (n === 1 ? 'día' : 'días') : '';
    const linea = [cap(largo(o.fecha)), o.hora, o.lugar].filter(Boolean).map(esc).join(', ');
    const priv = privado?.carreras?.[o.fecha] || {};
    const enlaces = [...(o.enlaces || []), ...(priv.enlaces || []).map(l => ({ ...l, priv: true }))]
      .filter(l => /^https:\/\//.test(l.url || ''));
    const htmlEnlaces = enlaces.length
      ? `<div class="obj-links">${enlaces.map(l => `<a href="${esc(l.url)}"${l.priv ? ' class="priv"' : ''} target="_blank" rel="noopener noreferrer">${esc(l.texto || 'Enlace')} ↗</a>`).join('')}</div>`
      : '';
    const htmlTiempo = Array.isArray(o.coords) && n >= 0 && n <= 7 ? `<div class="obj-tiempo" data-tiempo="${o.fecha}">Buscando la previsión…</div>` : '';
    return `<div class="obj-item${n < 0 ? ' pasado' : ''}"><button type="button" class="${cls}" data-iso="${o.fecha}">
      <span class="obj-n">${cifra}<small>${sub}</small></span>
      <span class="obj-t">
        <span class="obj-nom">${esc(o.nombre)}</span>
        <span class="obj-lin">${linea}${o.estado ? `. ${esc(cap(o.estado))}` : ''}</span>
        ${o.meta ? `<span class="obj-meta">Objetivo: ${esc(o.meta)}</span>` : ''}
        ${o.nota ? `<span class="obj-nota">${esc(o.nota)}</span>` : ''}
        ${priv.nota ? `<span class="obj-priv">${esc(priv.nota)}</span>` : ''}
      </span>
    </button>${htmlTiempo}${htmlEnlaces}</div>`;
  }).join('') || '<p class="vacio">Sin carreras a la vista.</p>';
  rellenarTiempo();
}
const cuando = iso => new Intl.DateTimeFormat('es-ES', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
function pintarPie() {
  const pl = plan?.actualizado ? cuando(plan.actualizado) : '—';
  const da = datos?.actualizado ? cuando(datos.actualizado) : 'sin datos';
  const txt = `Plan actualizado el ${esc(pl)}.<br>Datos de COROS y Hevy, el ${esc(da)}.`;
  $('pie').innerHTML = txt;
}
/* ---------- Datos personales (PIN) ----------
   Se piden al servidor con el PIN y solo viven en memoria: al recargar, se vuelven a ocultar. */
let privado = null;
const dPin = $('dPin');
function pintarBtnPriv() { $('btnPriv').textContent = privado ? 'Ocultar datos personales' : 'Ver datos personales'; }
$('btnPriv').addEventListener('click', () => {
  if (privado) { privado = null; pintarBtnPriv(); pintarObjetivos(); return; }
  $('pinIn').value = ''; $('pinMsg').textContent = '';
  dPin.showModal();
});
$('pinCerrar').addEventListener('click', () => dPin.close());
dPin.addEventListener('click', e => { if (e.target === dPin) dPin.close(); });
$('fPin').addEventListener('submit', async e => {
  e.preventDefault();
  const msg = $('pinMsg');
  msg.textContent = 'Comprobando…';
  try {
    const r = await fetch('/api/privado', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: $('pinIn').value }), cache: 'no-store'
    });
    if (r.ok) { privado = await r.json(); dPin.close(); pintarBtnPriv(); pintarObjetivos(); return; }
    msg.textContent = r.status === 401 ? 'PIN incorrecto.'
      : r.status === 429 ? 'Demasiados intentos. Prueba dentro de un rato.'
      : r.status === 503 ? 'Falta configurar el PIN o los datos en el servidor.'
      : 'No se ha podido comprobar.';
  } catch { msg.textContent = 'No se ha podido comprobar.'; }
  $('pinIn').select();
});

function pintarPlan() {
  pintarCuenta(); pintarHoy(); pintarMes(); pintarObjetivos(); pintarPie();
}

/* ============================================================
   VISTA DATOS
   ============================================================ */
function horasSemana(lunes) {
  const v = {};
  for (let i = 0; i < 7; i++) {
    for (const a of actsPorDia.get(sumar(lunes, i)) || []) {
      if (ENTRENO.has(a.tipo)) v[a.tipo] = (v[a.tipo] || 0) + (a.duracion_s || 0) / 3600;
    }
  }
  return v;
}

/* Titular de cada tarjeta: la conclusión en grande y una frase */
const titular = (t, x) => `<p class="tit">${t}</p>${x ? `<p>${x}</p>` : ''}`;

/* Horas por semana: 8 semanas, se toca una y se ve su desglose. Al empezar la semana
   (lunes a miércoles) sale elegida la anterior, que ya está completa. */
let semSel = null;
function pintarSemana() {
  const l0 = lunesDe(hoy);
  const sem = Array.from({ length: 8 }, (_, i) => sumar(l0, -7 * (7 - i))).map(l => {
    const v = horasSemana(l);
    return { l, v, t: Object.values(v).reduce((a, b) => a + b, 0) };
  });
  if (!sem.some(s => s.l === semSel)) semSel = diaSem(hoy) <= 2 ? sem[6].l : l0;
  const s = sem.find(x => x.l === semSel), actual = semSel === l0;
  const media = sem.slice(0, 7).reduce((a, x) => a + x.t, 0) / 7;
  const max = Math.max(1, media, ...sem.map(x => x.t));
  let frase;
  if (actual) {
    let prog = 0, hechas = 0;
    for (let iso = l0; iso <= hoy; iso = sumar(iso, 1)) for (const x of dia(iso).sesiones) {
      const t = tipo(x.tipo);
      if ((!ENTRENO.has(t) && t !== 'objetivo') || x.provisional || (iso === hoy && x.estado !== 'hecho')) continue;
      prog++; if (x.estado === 'hecho') hechas++;
    }
    frase = (prog ? `${hechas} de ${prog} ${prog === 1 ? 'sesión' : 'sesiones'} del plan hasta ahora. ` : 'La semana acaba de empezar. ') + (fechaDatos ? `Datos hasta el ${corta(sumar(fechaDatos, -1))}.` : '');
  } else {
    const dif = s.t - media;
    frase = Math.abs(dif) < 0.25 ? 'Como tu media.' : `${hm(Math.abs(dif))} ${dif > 0 ? 'más' : 'menos'} que tu media.`;
  }
  const nom = actual ? 'Esta semana' : semSel === sem[6].l ? 'La semana pasada' : `Semana del ${corta(semSel)}`;
  $('semCard').innerHTML = `<h2 class="preg">${nom}</h2><p class="tit xl">${hm(s.t)}</p><p>${frase}</p>
    <div class="barras" style="--media:${(media / max * 100).toFixed(1)}%">${sem.map(x => `<button type="button" data-sem="${x.l}" aria-pressed="${x.l === semSel}" aria-label="Semana del ${corta(x.l)}: ${hm(x.t)}">${DEPORTES.filter(d => x.v[d.clave]).map(d => `<i style="height:${(x.v[d.clave] / max * 100).toFixed(1)}%;background:${d.color}"></i>`).join('')}</button>`).join('')}</div>
    <div class="barras-x" aria-hidden="true">${sem.map(x => `<span>${corta(x.l).replace(' ', '<br>')}</span>`).join('')}</div>
    <div class="reparto">${DEPORTES.map(d => `<span class="rep"><i style="background:${d.color}"></i>${d.nombre}<b>${s.v[d.clave] ? hm(s.v[d.clave]) : '0'}</b></span>`).join('')}</div>
    <p class="expl">La línea es tu media de las 7 semanas completas: ${hm(media)}.</p>`;
}
$('semCard').addEventListener('click', e => {
  const b = e.target.closest('[data-sem]');
  if (!b) return;
  transicion('suave', () => {
    semSel = b.dataset.sem; pintarSemana();
    document.querySelector(`[data-sem="${semSel}"]`)?.focus();
  });
});

const ESTADO_CARGA = { Optimized: 'En su punto', Maintaining: 'De mantenimiento', Performance: 'De rendimiento', Decreasing: 'Bajando', Excessive: 'Excesiva', Overreaching: 'Excesiva' };
function pintarCarga() {
  const c = (datos?.carga || []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (!c.length) { $('cargaTxt').textContent = 'Aún no hay datos de carga.'; $('gCarga').innerHTML = ''; return; }
  const u = c[c.length - 1];
  const pct = Math.round((u.ratio - 1) * 100);
  $('cargaTxt').innerHTML = titular(esc(ESTADO_CARGA[u.estado] || u.estado), `${pct ? `Estos días entrenas un ${Math.abs(pct)} % ${pct > 0 ? 'más' : 'menos'} de lo habitual` : 'Estos días entrenas lo habitual'}, según COROS (${corta(u.fecha)}).`);
  if (!$('cargaMas').open) return;              // la gráfica necesita ancho real
  const corta_ = { nombre: 'Estos días', color: 'var(--txt)', puntos: c.map(x => ({ x: diaN(x.fecha), y: x.corta })) };
  const larga_ = { nombre: 'Lo habitual', color: 'var(--mut)', guiones: true, puntos: c.map(x => ({ x: diaN(x.fecha), y: x.larga })) };
  lineas($('gCarga'), {
    series: [corta_, larga_],
    fmtY: t => String(Math.round(t)),
    fmtX: n => corta(deDiaN(n)),
    fmtTip: (n, filas) => {
      const r = c.find(x => diaN(x.fecha) === n);
      return `<b>${esc(cap(largo(deDiaN(n))))}</b>` + filas.map(f => `<span><i class="${f.s.guiones ? 'guion' : ''}" style="background:${f.s.color}"></i>${f.s.nombre} ${Math.round(f.p.y)}</span>`).join('') +
        (r ? `<span class="tot">Relación ${num(r.ratio, 2)}</span>` : '');
    }
  });
}

$('cargaMas').addEventListener('toggle', pintarCarga);

function pintar10K() {
  const obj = (plan.objetivos || []).find(o => /10k/i.test(o.corto || o.nombre || '') && o.fecha >= hoy) || (plan.objetivos || []).find(o => /10k/i.test(o.corto || ''));
  const meta = obj?.meta_s;
  const forma = (datos?.forma || []).filter(f => f.p10k_s).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const u = forma[forma.length - 1];
  if (!u) $('pred').innerHTML = '<p class="vacio">Aún no hay predicción de COROS.</p>';
  else {
    const m = meta ? meta[0] - u.p10k_s : null;
    $('pred').innerHTML = titular(mmss(u.p10k_s), `Predicción de COROS del ${corta(u.fecha)}, por pulso y VO2max. No cuenta si las piernas aguantan 10 km.` +
      (m === null ? '' : ` Tu objetivo es ${mmss(meta[0])}-${mmss(meta[1])}: ${mmss(Math.abs(m))} ${m >= 0 ? 'de margen' : 'por encima'}.`));
  }

  // Ritmo de los rodajes hechos en el rango de pulso fácil
  const runs = [];
  for (const l of actsPorDia.values()) for (const a of l) {
    if (a.tipo === 'carrera' && a.ritmo_s_km && a.fc_media >= PULSO_FACIL[0] && a.fc_media <= PULSO_FACIL[1] && (a.distancia_km || 0) >= 2) runs.push(a);
  }
  runs.sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (!runs.length) { $('ritmoTxt').textContent = 'Aún no hay rodajes en ese rango de pulso.'; $('gRitmo').innerHTML = ''; return; }
  const ult = runs[runs.length - 1];
  const media5 = runs.map((a, i) => {
    const v = runs.slice(Math.max(0, i - 4), i + 1);
    return { x: diaN(a.fecha), y: v.reduce((s, r) => s + r.ritmo_s_km, 0) / v.length };
  });
  const iUlt = runs.length - 1, objetivo = diaN(ult.fecha) - 90;
  let iAnt = -1;
  for (let i = 4; i < iUlt; i++) if (diaN(runs[i].fecha) <= objetivo) iAnt = i;
  const ahora = media5[iUlt].y;
  let tit = `${mmss(ahora)}/km`;
  if (iAnt >= 0) {
    const dif = Math.round(media5[iAnt].y - ahora);
    tit = dif >= 5 ? `${dif} s/km más rápido que hace 3 meses` : dif <= -5 ? `${-dif} s/km más lento que hace 3 meses` : 'Igual que hace 3 meses';
  }
  $('ritmoTxt').innerHTML = titular(tit, `${mmss(ahora)}/km de media en tus últimos ${Math.min(5, runs.length)} rodajes fáciles.`);
  lineas($('gRitmo'), {
    series: [
      { nombre: 'Ritmo', color: DEPORTES[0].color, sinLinea: true, puntos: runs.map(a => ({ x: diaN(a.fecha), y: a.ritmo_s_km, a })) },
      { nombre: 'Media de 5', color: 'var(--txt)', sinMarcas: true, puntos: media5 }
    ],
    invertir: true, marcadores: true, tiempo: true,
    fmtY: t => mmss(t), fmtX: n => corta(deDiaN(n)),
    fmtTip: (n, filas) => {
      const a = filas.find(f => f.p.a)?.p.a;
      const m = filas.find(f => !f.p.a)?.p;
      return a ? `<b>${esc(cap(largo(a.fecha)))}</b><span>${mmss(a.ritmo_s_km)}/km · ${a.fc_media} ppm</span><span>${num(a.distancia_km, 2)} km</span>${m ? `<span class="tot">Media de 5: ${mmss(m.y)}/km</span>` : ''}` : '';
    }
  });
}

/* ---------- Km corriendo por semana ----------
   Aviso de subida fuerte: más de un 30 % y al menos 5 km sobre la semana anterior,
   que es cuando más se cargan los tendones. Color de estado (aviso) + ▲ + texto. */
const AVISO = '#ffd447';
const SUBIDA = { pct: 0.3, km: 5, base: 5, saltoDesdeCero: 15 };
const kmSemana = lunes => {
  let km = 0;
  for (let i = 0; i < 7; i++) for (const a of actsPorDia.get(sumar(lunes, i)) || []) if (a.tipo === 'carrera') km += a.distancia_km || 0;
  return km;
};
function pintarKm() {
  const l0 = lunesDe(hoy);
  const semanas = Array.from({ length: 9 }, (_, i) => sumar(l0, -7 * (8 - i)));
  const km = semanas.map(kmSemana);
  const filas = semanas.slice(1).map((l, i) => {
    const v = km[i + 1], prev = km[i];
    // Con una semana anterior casi vacía, un % no dice nada (de 0 a 6 km es "+∞ %"):
    // ahí solo avisa si saltas de golpe a 15 km o más.
    const sube = prev >= SUBIDA.base ? v - prev >= SUBIDA.km && v > prev * (1 + SUBIDA.pct) : v >= SUBIDA.saltoDesdeCero;
    return { etiqueta: corta(l), titulo: `Semana del ${corta(l)}${sube ? ' · ▲ subida fuerte' : ''}`, valores: sube ? { subida: v } : { km: v }, actual: l === l0, sube, v, prev };
  });
  const series = [{ clave: 'km', nombre: 'Km', color: DEPORTES[0].color }, { clave: 'subida', nombre: 'Km con subida fuerte', color: AVISO }];
  barrasApiladas($('gKm'), { datos: filas, series, fmtValor: v => `${num(v, 1)} km`, fmtEje: t => `${t}` });
  const act = filas[filas.length - 1], ant = filas[filas.length - 2];
  $('kmTxt').innerHTML = titular(`${num(act.v, 1)} km esta semana`, (act.sube ? '<b>Es una subida fuerte: vigila gemelos y Aquiles.</b> ' : '') + `La pasada, ${num(ant.v, 1)} km.`);
  $('kmExpl').textContent = filas.some(f => f.sube) ? 'En amarillo, las semanas en que subiste de golpe (más de un 30 % y 5 km): es cuando más sufren los tendones.' : '';
}

/* ---------- Series contra el objetivo ----------
   Cada serie es un punto sobre una pista: a la derecha, más rápido. La franja verde
   es el objetivo del plan (ritmo_obj). Valor y ✓/rápida/lenta siempre en texto. */
function htmlSerie(s, obj, titulo) {
  const ps = s.reps.map(r => r.ritmo_s_km);
  const lo = Math.min(...ps, obj ? obj[0] : Infinity) - 8;   // más rápido
  const hi = Math.max(...ps, obj ? obj[1] : -Infinity) + 8;  // más lento
  const x = p => ((hi - p) / (hi - lo)) * 100;               // rápido → derecha
  const banda = obj ? `<i class="ser-banda" style="left:${x(obj[1]).toFixed(1)}%;width:${(x(obj[0]) - x(obj[1])).toFixed(1)}%"></i>` : '';
  const filas = s.reps.map((r, i) => {
    const est = !obj ? '' : r.ritmo_s_km < obj[0] ? 'rápida' : r.ritmo_s_km > obj[1] ? 'lenta' : '✓';
    const cls = !obj ? '' : est === '✓' ? 'ok' : 'fuera';
    const extra = [r.dist_m >= 100 ? (r.dist_m >= 1000 ? `${num(r.dist_m / 1000, 2)} km` : `${r.dist_m} m`) : '', r.fc ? `${r.fc} ppm` : ''].filter(Boolean).join(' · ');
    return `<li title="${esc(`Serie ${i + 1}: ${mmss(r.ritmo_s_km)}/km${extra ? ' · ' + extra : ''}`)}"><span class="ser-n">${i + 1}</span>
      <span class="ser-pista">${banda}<i class="ser-punto ${cls}" style="left:${x(r.ritmo_s_km).toFixed(1)}%"></i></span>
      <span class="ser-v">${mmss(r.ritmo_s_km)}${est ? `<small class="${cls}">${est}</small>` : ''}</span></li>`;
  }).join('');
  const dentro = obj ? s.reps.filter(r => r.ritmo_s_km >= obj[0] && r.ritmo_s_km <= obj[1]).length : null;
  const media = Math.round(ps.reduce((a, b) => a + b, 0) / ps.length);
  return `<div class="ser">
    <div class="ser-cab"><b>${esc(titulo)}</b><span>${cap(largo(s.fecha))}</span></div>
    <p class="expl">${obj ? `Tocaba ${mmss(obj[0])}–${mmss(obj[1])}/km (franja verde). <b>${dentro} de ${s.reps.length}</b> dentro. ` : ''}Media, ${mmss(media)}/km${!obj ? refDe(s) : ''}</p>
    <ol class="ser-l">${filas}</ol>
    <div class="ser-eje"><span></span><span><span>más lento</span><span>más rápido</span></span><span></span></div>
  </div>`;
}
function refDe(s) {
  const m = (plan.marcas || []).find(x => x.prueba === '10K' && x.fecha > s.fecha && entre(s.fecha, x.fecha) <= 45);
  return m ? `. Son de referencia: las hiciste ${entre(s.fecha, m.fecha) >= 28 ? 'un mes' : `${entre(s.fecha, m.fecha)} días`} antes de tu 10K en ${mmss(m.tiempo_s)} (${mmss(m.tiempo_s / 10)}/km).` : '. De referencia (sin ritmo objetivo).';
}
function pintarSeries() {
  const hechas = (datos?.series || []).slice().sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 4);
  const sesPlan = iso => (plan.dias?.[iso]?.sesiones || []).find(s => s.ritmo_obj);
  const prox = Object.keys(plan.dias || {}).filter(iso => iso >= hoy && sesPlan(iso) && !hechas.some(h => h.fecha === iso)).sort();
  let h = hechas.map(s => { const p = sesPlan(s.fecha); return htmlSerie(s, p?.ritmo_obj, p?.titulo || s.nombre || 'Series'); }).join('');
  if (prox.length) {
    h += `<ul class="ser-prox">${prox.map(iso => { const p = sesPlan(iso); return `<li><span>${esc(cap(largo(iso)))} · ${esc(p.titulo)}</span><span>${mmss(p.ritmo_obj[0])}–${mmss(p.ritmo_obj[1])}/km</span></li>`; }).join('')}</ul>
      <p class="expl">Cuando las hagas, aquí saldrá cada serie contra su franja.</p>`;
  }
  $('series').innerHTML = h || '<p class="vacio">Aún no hay series.</p>';
}

/* ---------- Fuerza de pierna (Hevy) ---------- */
const PIERNA = /sentadilla|peso muerto|caderas|gemelo|zancada|b[uú]lgara|prensa|talones/i;
const FISIO = /spanish squat|isom[eé]tric|analgesia|talones de pie en escal|plano inclinado/i;
let fzaSel = null;
const nombreCorto = n => n.replace(/\s*\(Barra\)\s*$/, '');
function pintarFuerza() {
  const desde = sumar(hoy, -365);
  const ses = (datos?.hevy || []).filter(h => h.fecha >= desde && h.fecha <= hoy && Array.isArray(h.detalle)).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const cuenta = new Map();
  for (const h of ses) for (const e of h.detalle) if (e.kg && PIERNA.test(e.nombre)) cuenta.set(e.nombre, (cuenta.get(e.nombre) || 0) + 1);
  const lista = [...cuenta].filter(([, n]) => n >= 4).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
  if (!lista.length) {
    $('fzaSel').innerHTML = ''; $('gFza').innerHTML = '';
    $('fzaTxt').textContent = 'Aún no hay ejercicios de pierna con peso suficientes para ver una progresión.';
  } else {
    if (!lista.includes(fzaSel)) fzaSel = lista.find(n => /^Sentadilla \(Barra\)/.test(n)) || lista[0];
    $('fzaSel').innerHTML = lista.map(n => `<button type="button" class="chip-b${n === fzaSel ? ' on' : ''}" aria-pressed="${n === fzaSel}" data-ej="${esc(n)}">${esc(nombreCorto(n))}</button>`).join('');
    const pts = [];
    for (const h of ses) { const e = h.detalle.find(x => x.nombre === fzaSel && x.kg); if (e) pts.push({ x: diaN(h.fecha), y: e.kg, e, fecha: h.fecha }); }
    lineas($('gFza'), {
      series: [{ nombre: nombreCorto(fzaSel), color: DEPORTES[3].color, puntos: pts }],
      marcadores: true, alto: 180,
      fmtY: t => `${num(t, 1)} kg`, fmtX: n => corta(deDiaN(n)),
      fmtTip: (n, filas) => { const p = filas[0].p; return `<b>${esc(cap(largo(p.fecha)))}</b><span>${num(p.e.kg, 1)} kg × ${p.e.reps_kg}</span><span>${p.e.series} series</span>`; }
    });
    const mejor = pts.reduce((m, p) => (p.y > m.y || (p.y === m.y && p.e.reps_kg > m.e.reps_kg) ? p : m), pts[0]);
    const ult = pts[pts.length - 1];
    $('hFza').textContent = nombreCorto(fzaSel);
    $('fzaTxt').innerHTML = titular(`${num(ult.y, 1)} kg × ${ult.e.reps_kg}`, `El ${corta(ult.fecha)}. Tu máximo del último año, ${num(mejor.y, 1)} kg × ${mejor.e.reps_kg} (${corta(mejor.fecha)}).`);
  }

  // Semanas con ejercicios del fisio, desde la primera vez que aparecen en el último año
  // Cuentan los de Hevy y los marcados como hechos en el calendario
  const diasFisio = new Set(ses.filter(h => h.detalle.some(e => FISIO.test(e.nombre))).map(h => h.fecha));
  for (const f of new Set([...Object.keys(hechos), ...Object.keys(plan.dias || {})])) {
    if (f >= desde && f <= hoy && dia(f).sesiones.some(s => tipo(s.tipo) === 'fisio' && s.estado === 'hecho')) diasFisio.add(f);
  }
  const conFisio = [...diasFisio].sort().map(fecha => ({ fecha }));
  if (!conFisio.length) { $('fisio').innerHTML = '<p class="vacio">Sin ejercicios del fisio en el último año.</p>'; return; }
  // Desde el bloque actual: si hubo más de 8 semanas sin ellos, empieza de nuevo ahí
  let ini = 0;
  for (let i = 1; i < conFisio.length; i++) if (entre(conFisio[i - 1].fecha, conFisio[i].fecha) > 56) ini = i;
  const l0 = lunesDe(hoy), lIni = lunesDe(conFisio[ini].fecha);
  const hechas = new Set(conFisio.map(h => lunesDe(h.fecha)));
  const semanas = [];
  for (let l = lIni; l <= l0; l = sumar(l, 7)) semanas.push(l);
  const n = semanas.filter(l => hechas.has(l)).length;
  // Semanas seguidas; la actual solo suma, no rompe la racha si aún no toca
  let seg = 0;
  for (let i = semanas.length - 1; i >= 0; i--) { if (hechas.has(semanas[i])) seg++; else if (semanas[i] !== l0) break; }
  $('fisio').innerHTML = titular(seg ? `${seg} ${seg === 1 ? 'semana' : 'semanas seguidas'}` : 'Se ha cortado la racha', `${n} de ${semanas.length} semanas desde el ${corta(lIni)}. Al tendón lo protege la constancia.`) +
    `<div class="fisio" role="img" aria-label="${n} de ${semanas.length} semanas con ejercicios del fisio">${semanas.map(l => `<i class="${hechas.has(l) ? 'si' : ''}" title="${esc(`Semana del ${corta(l)}: ${hechas.has(l) ? 'sí' : 'no'}`)}"></i>`).join('')}</div>`;
}
$('fzaSel').addEventListener('click', e => {
  const b = e.target.closest('[data-ej]');
  if (!b) return;
  transicion('suave', () => { fzaSel = b.dataset.ej; pintarFuerza(); });
});

/* ---------- Mejores marcas ----------
   Las de plan.marcas (tiempo oficial). Si en una carrera del plan ya corrida el
   reloj da un tiempo mejor, pasa a ser la marca hasta que se apunte el oficial. */
const DIST_PRUEBA = { '10K': 10, 'Media maratón': 21.0975 };
function pintarMarcas() {
  const marcas = (plan.marcas || []).map(m => ({ ...m }));
  for (const o of plan.objetivos || []) {
    if (o.fecha > hoy) continue;
    const txt = `${o.corto || ''} ${o.nombre || ''}`;
    const prueba = /10k/i.test(txt) ? '10K' : /media|21k/i.test(txt) ? 'Media maratón' : null;
    if (!prueba) continue;
    const minKm = prueba === '10K' ? 9.5 : 20.5;
    const a = (actsPorDia.get(o.fecha) || []).filter(x => x.tipo === 'carrera' && (x.distancia_km || 0) >= minKm)
      .sort((x, y) => y.distancia_km - x.distancia_km)[0];
    if (!a) continue;
    const m = marcas.find(x => x.prueba === prueba);
    const nueva = { prueba, tiempo_s: a.duracion_s, fecha: o.fecha, nombre: o.nombre, reloj: true, nueva: true };
    if (!m) marcas.push(nueva);
    else if (a.duracion_s < m.tiempo_s) Object.assign(m, nueva, { anterior: m.tiempo_s });
  }
  if (!marcas.length) { $('marcas').innerHTML = '<p class="vacio">Sin marcas apuntadas.</p>'; return; }
  $('marcas').innerHTML = `<div class="marcas">${marcas.map(m => {
    const dist = DIST_PRUEBA[m.prueba];
    return `<div class="marca">
      <p class="marca-p">${esc(m.prueba)}${m.nueva ? '<span class="marca-nueva">Nueva</span>' : ''}</p>
      <p class="marca-t">${mmss(m.tiempo_s)}</p>
      <p class="marca-d">${dist ? `${mmss(m.tiempo_s / dist)}/km, ` : ''}${esc(corta(m.fecha))} ${m.fecha.slice(0, 4)}</p>
      ${m.reloj ? `<p class="marca-d">Tiempo del reloj${m.anterior ? `; antes ${mmss(m.anterior)}` : ''}. Pásame el oficial y lo cambio.</p>` : ''}
    </div>`;
  }).join('')}</div>`;
}

/* ---------- Tu año ---------- */
function pintarAnio() {
  const y = hoy.slice(0, 4);
  $('hAnio').textContent = `Días entrenados en ${y}`;
  const por = Object.fromEntries(DEPORTES.map(d => [d.clave, { n: 0, h: 0, km: 0 }]));
  const dias = new Set();
  let larga = null, semMax = null;
  const horasSem = new Map();
  for (const [iso, l] of actsPorDia) {
    if (!iso.startsWith(y) || iso > hoy) continue;
    for (const a of l) {
      if (!ENTRENO.has(a.tipo)) continue;
      const p = por[a.tipo];
      p.n++; p.h += (a.duracion_s || 0) / 3600;
      if (a.tipo !== 'fuerza') p.km += a.distancia_km || 0;
      dias.add(iso);
      const ls = lunesDe(iso); horasSem.set(ls, (horasSem.get(ls) || 0) + (a.duracion_s || 0) / 3600);
      if (a.tipo === 'carrera' && (!larga || (a.distancia_km || 0) > larga.distancia_km)) larga = a;
    }
  }
  for (const [l, hh] of horasSem) if (!semMax || hh > semMax[1]) semMax = [l, hh];
  let racha = 0, cur = 0, prev = null;
  for (const d of [...dias].sort()) { cur = prev && entre(prev, d) === 1 ? cur + 1 : 1; racha = Math.max(racha, cur); prev = d; }
  const horas = Object.values(por).reduce((s, p) => s + p.h, 0);
  const transcurridos = entre(`${y}-01-01`, hoy) + 1;
  $('anioDias').innerHTML = titular(`${dias.size} de ${transcurridos}`, `Tu mejor racha, ${racha} días seguidos.`);
  const maxH = Math.max(1, ...DEPORTES.map(d => por[d.clave].h));
  $('anioHoras').innerHTML = titular(`${Math.round(horas)} horas`, semMax ? `La semana con más, la del ${corta(semMax[0])}: ${hm(semMax[1])}.` : '') +
    `<div class="hbar">${DEPORTES.slice().sort((a, b) => por[b.clave].h - por[a.clave].h).map(d => { const p = por[d.clave]; return `<span>${d.nombre}</span><span><i style="width:${(p.h / maxH * 100).toFixed(1)}%;background:${d.color}"></i></span><span>${Math.round(p.h)} h${p.km ? `, ${num(p.km, 0)} km` : ''}</span>`; }).join('')}</div>` +
    (larga ? `<p class="expl">Salida más larga corriendo: ${num(larga.distancia_km, 1)} km (${corta(larga.fecha)}).</p>` : '');

  // Mapa de constancia: 12 meses, un cuadrado por día
  $('legMapa').innerHTML = DEPORTES.map(d => `<span class="rep"><i style="background:${d.color}"></i>${d.nombre}</span>`).join('') +
    '<span class="rep"><i style="background:var(--s2)"></i>Sin entreno</span>';
  let h = '';
  for (let m = 0; m < 12; m++) {
    const ini = `${y}-${String(m + 1).padStart(2, '0')}-01`;
    const nd = new Date(Date.UTC(+y, m + 1, 0)).getUTCDate();
    let celdas = '<span></span>'.repeat(diaSem(ini));
    for (let d = 1; d <= nd; d++) {
      const iso = `${ini.slice(0, 8)}${String(d).padStart(2, '0')}`;
      const t = {};
      for (const a of actsPorDia.get(iso) || []) if (ENTRENO.has(a.tipo)) t[a.tipo] = (t[a.tipo] || 0) + (a.duracion_s || 0);
      const dom = Object.entries(t).sort((a, b) => b[1] - a[1])[0]?.[0];
      const fut = iso > hoy;
      const tit = `${corta(iso)}${Object.keys(t).length ? ' · ' + Object.entries(t).map(([k, v]) => `${TIPOS[k].lbl} ${dur(v)}`).join(', ') : fut ? '' : ' · sin entreno'}`;
      celdas += `<span class="${['mp-d', dom ? `t-${dom}` : '', fut ? 'fut' : '', iso === hoy ? 'hoy' : ''].filter(Boolean).join(' ')}"${fut ? '' : ` data-iso="${iso}"`} title="${esc(tit)}"></span>`;
    }
    h += `<div class="mp-mes"><p class="mp-t">${MES3[m]}</p><div class="mp-g">${celdas}</div></div>`;
  }
  $('mapa').innerHTML = h;
}

/* ---------- Tiempo para la carrera (Open-Meteo) ----------
   Solo desde 7 días antes, para carreras con coords. Se pide una vez por carrera y sesión. */
const tiempoCache = new Map();
const cielo = c => c === 0 ? 'Despejado' : c <= 2 ? 'Poco nuboso' : c === 3 ? 'Nublado' : c <= 48 ? 'Niebla' : c <= 57 ? 'Llovizna'
  : c <= 67 ? 'Lluvia' : c <= 77 ? 'Nieve' : c <= 82 ? 'Chubascos' : c <= 86 ? 'Nieve' : 'Tormenta';
function pedirTiempo(o) {
  if (!tiempoCache.has(o.fecha)) {
    const [lat, lon] = o.coords;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      '&hourly=temperature_2m,apparent_temperature,precipitation_probability,relative_humidity_2m,wind_speed_10m,weather_code' +
      `&timezone=Europe%2FMadrid&start_date=${o.fecha}&end_date=${o.fecha}`;
    const p = fetch(url, { cache: 'no-store' }).then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
    p.catch(() => tiempoCache.delete(o.fecha));
    tiempoCache.set(o.fecha, p);
  }
  return tiempoCache.get(o.fecha);
}
function rellenarTiempo() {
  for (const el of document.querySelectorAll('[data-tiempo]')) {
    const o = (plan.objetivos || []).find(x => x.fecha === el.dataset.tiempo);
    if (!o) continue;
    const hora = (o.hora || '09:00').slice(0, 2);
    pedirTiempo(o).then(j => {
      const i = (j.hourly?.time || []).indexOf(`${o.fecha}T${hora}:00`);
      if (i < 0) throw new Error('sin hora');
      const v = k => j.hourly[k]?.[i];
      el.innerHTML = `Previsión a las ${Number(hora)}:00: <b>${Math.round(v('temperature_2m'))} °C</b> (sensación ${Math.round(v('apparent_temperature'))} °C) · ${cielo(v('weather_code'))} · lluvia ${v('precipitation_probability') ?? '—'} % · viento ${Math.round(v('wind_speed_10m'))} km/h · humedad ${v('relative_humidity_2m')} %<small>Previsión de Open-Meteo; se afina según se acerca el día.</small>`;
    }).catch(() => { el.textContent = 'No he podido cargar la previsión del tiempo.'; });
  }
}

const ANCHA = window.matchMedia('(min-width:960px)');
let sub = 'semana';
const PINTAR = {
  semana: () => { pintarSemana(); pintarCarga(); },
  correr: () => { pintar10K(); pintarKm(); pintarMarcas(); pintarSeries(); },
  fuerza: () => pintarFuerza(),
  anio: () => pintarAnio()
};
function pintarDatos() {
  if ($('vDatos').hidden) return;          // los gráficos necesitan ancho real
  if (!datos) { $('semCard').innerHTML = '<p class="vacio">No he podido cargar los datos.</p>'; return; }
  // En pantallas anchas se ve todo a la vez, sin subpestañas (lo hace el CSS)
  if (ANCHA.matches) { $('cargaMas').open = true; for (const f of Object.values(PINTAR)) f(); }
  else PINTAR[sub]();
}
$('subtabs').addEventListener('click', e => {
  const b = e.target.closest('[data-sub]');
  if (!b) return;
  const orden = Object.keys(PINTAR), antes = orden.indexOf(sub);
  if (b.dataset.sub === sub) return;
  transicion(orden.indexOf(b.dataset.sub) > antes ? 'sub-sig' : 'sub-ant', () => {
    sub = b.dataset.sub;
    for (const x of $('subtabs').children) x.setAttribute('aria-pressed', String(x === b));
    for (const k of orden) $(`s-${k}`).hidden = k !== sub;
    pintarDatos();
    entrarGraficas();
  });
});

/* Las gráficas se dibujan la primera vez que cada tarjeta asoma tras abrir Datos.
   "espera" esconde barras y líneas hasta entonces; "entra" las anima. */
const vistas = new IntersectionObserver(es => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    vistas.unobserve(e.target);
    e.target.classList.replace('espera', 'entra');
    setTimeout(() => e.target.classList.remove('entra'), 1600);
  }
}, { threshold: 0.15 });
function entrarGraficas() {
  if (QUIETO.matches) return;
  for (const t of document.querySelectorAll('#vDatos .tarjeta')) {
    if (!t.offsetParent) continue;
    t.classList.remove('entra'); t.classList.add('espera');
    vistas.unobserve(t); vistas.observe(t);
  }
}

/* ---------- Pestañas ----------
   Cada una tiene su dirección (#calendario, #carreras, #datos): se puede volver atrás.
   #carreras es el calendario, bajando hasta las carreras. En pantallas anchas,
   Hoy y Calendario se ven a la vez (lo hace el CSS con main.plan). */
const VISTAS = { hoy: ['vHoy', 'tHoy'], calendario: ['vCal', 'tCal'], datos: ['vDatos', 'tDatos'] };
let vistaAct = 'hoy';
function irA(hash) {
  const h = hash.replace('#', '');
  const v = h === 'carreras' ? 'calendario' : VISTAS[h] ? h : 'hoy';
  for (const [k, [panel, tab]] of Object.entries(VISTAS)) {
    $(panel).hidden = k !== v;
    $(tab).setAttribute('aria-selected', String(k === v));
  }
  vistaAct = v;
  $('main').classList.toggle('plan', v !== 'datos');
  if (h === 'carreras') {
    $('carreras').scrollIntoView(ANCHA.matches ? { block: 'nearest' } : { block: 'start', behavior: 'instant' });
    $('carreras').focus({ preventScroll: true });
    // Señala la carrera de la cuenta atrás: en el PC ya está a la vista y sin esto no se nota el toque
    const c = $('objetivos').querySelector(`[data-iso="${$('cuenta').dataset.fecha}"]`)?.closest('.obj-item');
    if (c) { c.classList.remove('aqui'); void c.offsetWidth; c.classList.add('aqui'); setTimeout(() => c.classList.remove('aqui'), 1800); }
  }
  else window.scrollTo({ top: 0, behavior: 'instant' });
  if (v === 'datos') { pintarDatos(); entrarGraficas(); }
}
/* Con movimiento: hacia el lado de la pestaña. En pantallas anchas, Hoy y Calendario
   ya se ven a la vez y no hay nada que deslizar. */
function irAnimado(hash) {
  const h = hash.replace('#', ''), v = h === 'carreras' ? 'calendario' : VISTAS[h] ? h : 'hoy';
  const orden = Object.keys(VISTAS);
  if (v === vistaAct || (ANCHA.matches && v !== 'datos' && vistaAct !== 'datos')) irA(hash);
  else transicion(orden.indexOf(v) > orden.indexOf(vistaAct) ? 'tab-sig' : 'tab-ant', () => irA(hash));
}
const abrirVista = h => {
  if (location.hash !== h) history.pushState(null, '', h || location.pathname);
  irAnimado(h);
};
$('tHoy').addEventListener('click', () => {
  if (plan && sel !== hoy) { if (vistaAct === 'hoy') irDia(hoy); else { sel = hoy; pintarHoy(); } }
  abrirVista('');
});
$('tCal').addEventListener('click', () => abrirVista('#calendario'));
$('tDatos').addEventListener('click', () => abrirVista('#datos'));
$('cuenta').addEventListener('click', e => { e.preventDefault(); abrirVista('#carreras'); });
// Si el navegador ya anima el gesto de volver (iOS), no se anima dos veces
window.addEventListener('popstate', e => (e.hasUAVisualTransition ? irA : irAnimado)(location.hash));
let rz;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(pintarDatos, 150); });

/* ---------- Ficha de un día ---------- */
const ficha = $('ficha');
let fichaIso = null;
function abrir(iso) {
  fichaIso = iso;
  const info = dia(iso);
  $('fichaTit').textContent = cap(largo(iso)) + (iso === hoy ? ', hoy' : '');
  $('fichaCuerpo').innerHTML = htmlDia(info);
  if (!ficha.open) ficha.showModal();
}
$('fichaCerrar').addEventListener('click', () => ficha.close());
ficha.addEventListener('click', e => { if (e.target === ficha) ficha.close(); });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-iso]');
  if (b && !ficha.contains(b)) abrir(b.dataset.iso);
});

/* ---------- Checks de fisio y sombra ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-check]');
  if (!b) return;
  b.disabled = true;
  const nuevos = await marcarHecho(b.dataset.dia, b.dataset.check, b.dataset.hecho === '1');
  b.disabled = false;
  if (!nuevos) return;
  const pintar = () => {
    hechos = nuevos;
    recien = b.dataset.hecho === '1' ? { dia: b.dataset.dia, id: b.dataset.check } : null;
    pintarPlan(); pintarDatos();
    if (ficha.open) abrir(fichaIso);
    recien = null;
  };
  // Si se ha pedido el PIN, primero termina de cerrarse el diálogo y luego se mueve el bloque
  const dlg = document.querySelector('.dhecho');
  if (dlg && !QUIETO.matches) {
    getComputedStyle(dlg).opacity;                 // arranca ya la transición de cierre
    await Promise.allSettled(dlg.getAnimations().map(a => a.finished));
  }
  if (ficha.open) pintar(); else transicion('hecho', pintar);
});

/* ---------- Mes ---------- */
const irMes = m => { if (m !== mesVista) transicion(m > mesVista ? 'mes-sig' : 'mes-ant', () => { mesVista = m; pintarMes(); }); };
const moverMes = n => {
  const [y, m] = mesVista.split('-').map(Number);
  irMes(aISO(new Date(Date.UTC(y, m - 1 + n, 1))).slice(0, 7));
};
$('mesAnt').addEventListener('click', () => moverMes(-1));
$('mesSig').addEventListener('click', () => moverMes(1));
$('mesHoy').addEventListener('click', () => irMes(hoy.slice(0, 7)));

/* ---------- Arranque y refresco ---------- */
async function refrescar() {
  const [p, d, h] = await Promise.allSettled([cargar('plan.json'), cargar('datos.json'), leerHechos()]);
  const cambioDia = hoyISO() !== hoy;
  if (cambioDia) { if (sel === hoy) sel = hoyISO(); hoy = hoyISO(); mesVista = hoy.slice(0, 7); }
  let cambio = cambioDia;
  if (p.status === 'fulfilled' && marca(p.value) !== marca(plan)) { plan = p.value; cambio = true; }
  if (d.status === 'fulfilled' && marca(d.value) !== marca(datos)) { datos = d.value; prepararDatos(); cambio = true; }
  if (h.status === 'fulfilled' && JSON.stringify(h.value) !== JSON.stringify(hechos)) { hechos = h.value; cambio = true; }
  if (cambio && plan) { pintarPlan(); pintarDatos(); }
}

(async () => {
  const [p, d, h] = await Promise.allSettled([cargar('plan.json'), cargar('datos.json'), leerHechos()]);
  if (h.status === 'fulfilled') hechos = h.value;
  if (d.status === 'fulfilled') { datos = d.value; prepararDatos(); }
  if (p.status === 'fulfilled') {
    plan = p.value;
    pintarPlan();
    irA(location.hash);
    if (!QUIETO.matches) { $('main').classList.add('arranca'); setTimeout(() => $('main').classList.remove('arranca'), 1200); }
  } else {
    $('dia').innerHTML = '<p class="vacio">No he podido cargar el plan. Revisa la conexión y recarga.</p>';
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && plan) refrescar().catch(() => {}); });
  setInterval(() => { if (plan) refrescar().catch(() => {}); }, 10 * 60 * 1000);
})();
