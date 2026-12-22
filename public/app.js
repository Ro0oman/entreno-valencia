/* Calendario de entreno + datos.
   Lee plan.json y datos.json del propio servidor y de GitHub (raw) a la vez y
   se queda con la copia más reciente de cada uno ("actualizado"): así un push
   se ve en minutos aunque Coolify tarde en redesplegar. Sin dependencias. */

import { barrasApiladas, lineas } from './graficos.js';
import { leerHechos, marcarHecho } from './hechos.js';

const RAW = 'https://raw.githubusercontent.com/Ro0oman/entreno-valencia/main/public/';
const TZ = 'Europe/Madrid';

const CLAVES = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const INI = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const TIPOS = {
  carrera:  { lbl: 'Correr',   abbr: 'RUN' },
  boxeo:    { lbl: 'Boxeo',    abbr: 'BOX' },
  fuerza:   { lbl: 'Fuerza',   abbr: 'FZA' },
  bici:     { lbl: 'Bici',     abbr: 'BICI' },
  flexible: { lbl: 'Libre',    abbr: 'LIBRE' },
  descanso: { lbl: 'Descanso', abbr: 'DESC' },
  objetivo: { lbl: 'Carrera',  abbr: 'META' },
  paseo:    { lbl: 'Paseo',    abbr: 'PASEO' },
  fisio:    { lbl: 'Fisio',    abbr: 'FISIO' },
  otro:     { lbl: 'Otro',     abbr: '+' }
};
/* Deportes que cuentan en las gráficas. Orden fijo = orden de apilado y de
   colores (paleta validada: azul, naranja, aguamarina, amarillo). */
const DEPORTES = [
  { clave: 'carrera', nombre: 'Correr', color: '#257de0' },
  { clave: 'boxeo',   nombre: 'Boxeo',  color: '#f47230' },
  { clave: 'bici',    nombre: 'Bici',   color: '#00b894' },
  { clave: 'fuerza',  nombre: 'Fuerza', color: '#f2a600' }
];
const ENTRENO = new Set(DEPORTES.map(d => d.clave));
const PULSO_FACIL = [145, 162];

const tipo = t => (TIPOS[t] ? t : 'otro');
const abbrDe = s => (tipo(s.tipo) === 'objetivo' ? (s.corto || TIPOS.objetivo.abbr) : TIPOS[tipo(s.tipo)].abbr);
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

let plan = null;
let datos = null;
let hechos = {};            // checks de fisio y sombra: { fecha: { rutina: cuándo } }
let actsPorDia = new Map();
let fechaDatos = null;      // día (Madrid) de la última importación
let hoy = hoyISO();
let mesVista = hoy.slice(0, 7);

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
  const sesiones = base.map(s0 => {
    const s = { ...s0 };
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
const htmlCerrado = () =>
  `<p class="cerrado"><b>${esc(plan.cerrado?.titulo || 'Gimnasio cerrado')}</b>${esc(plan.cerrado?.texto || 'Hoy no hay boxeo.')}</p>`;
const resumen = info => {
  const t = info.sesiones.map(s => s.titulo || lblDe(s)).concat(info.extras.map(tituloDe));
  return t.length ? t.join(', ') : 'nada';
};
/* Fichas pequeñas para semana y mes: lo planificado + lo hecho fuera de plan */
/* Lo diario (isométricos, sombra) lleva "calendario": false: sale en la ficha del día, no en cada casilla */
const fichas = info => info.sesiones.filter(s => s.calendario !== false).map(s => ({ t: tipo(s.tipo), abbr: abbrDe(s), full: s.titulo || lblDe(s), prov: s.provisional, hecho: s.estado === 'hecho', falta: s.falta }))
  .concat(info.extras.filter(a => ENTRENO.has(a.tipo)).map(a => ({ t: a.tipo, abbr: TIPOS[a.tipo].abbr, full: tituloDe(a), hecho: true })));

/* ---------- Piezas ---------- */
const params = p => new URLSearchParams(p).toString();
function htmlAcciones(s, iso) {
  const pg = s.timer ? { p: 'fisio', s: s.timer } : s.sombra ? { s: s.sombra } : null;
  // r y d: qué rutina y qué día marcar al terminar. Solo si ese día se puede marcar.
  const marcable = s.rutina && iso <= hoy;
  let h = '';
  if (pg) h += `<a class="btn-sombra" href="sombra.html?${esc(params({ ...pg, ...(marcable && s.estado !== 'hecho' ? { r: s.rutina, d: iso } : {}) }))}">▶ ${s.timer ? 'Empezar' : 'Empezar sombra'}</a>`;
  if (marcable && s.check) h += `<button type="button" class="btn-check quitar" data-check="${esc(s.rutina)}" data-dia="${iso}" data-hecho="0">Quitar check</button>`;
  else if (marcable && !s.estado) h += `<button type="button" class="btn-check" data-check="${esc(s.rutina)}" data-dia="${iso}" data-hecho="1">✓ Marcar hecho</button>`;
  return h ? `<div class="acciones">${h}</div>` : '';
}
function htmlSesion(s, iso) {
  const t = tipo(s.tipo);
  const cls = ['ses', `t-${t}`, s.provisional ? 'prov' : '', s.falta ? 'falta' : ''].filter(Boolean).join(' ');
  const estado = s.estado === 'hecho' ? '<span class="est ok">✓ Hecho</span>'
    : s.estado === 'saltado' ? '<span class="est no">Saltado</span>'
    : s.falta ? '<span class="est no">Sin registro</span>' : '';
  return `<div class="${cls}">
    <div class="ses-top">
      <span class="chip">${esc(lblDe(s))}</span>
      ${s.hora ? `<span class="hora">${esc(s.hora)}</span>` : ''}
      ${s.provisional ? `<span class="prov-lbl">${s.opcional ? 'Opcional' : 'Provisional'}</span>` : ''}
      ${estado}
    </div>
    <h3>${esc(s.titulo || lblDe(s))}</h3>
    ${htmlDetalle(s)}
    ${s.pulso ? `<p class="pulso"><b>${esc(s.pulso)}</b> ppm</p>` : ''}
    ${htmlAcciones(s, iso)}
    ${s.dato ? `<p class="dato">${esc(s.dato)}</p>` : ''}
  </div>`;
}
/* Con "resumen", se ve solo esa línea y el detalle y los bloques quedan
   plegados en "Cómo se hace": así lo que se repite cada día no ocupa media pantalla. */
function htmlDetalle(s) {
  const det = s.detalle ? `<p class="det">${esc(s.detalle)}</p>` : '';
  const blq = (s.bloques || []).map(htmlBloque).join('');
  if (!s.resumen) return det + blq;
  return `<p class="det">${esc(s.resumen)}</p>` +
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
function htmlActividad(a) {
  const t = tipo(a.tipo);
  return `<div class="ses t-${t} act">
    <div class="ses-top"><span class="chip">${esc(TIPOS[t].lbl)}</span><span class="est ok">✓ Hecho</span></div>
    <h3>${esc(tituloDe(a))}</h3>
    <p class="dato">${esc(datoDe(a))}</p>
  </div>`;
}
function htmlCuerpo(info) {
  let h = info.cerrado ? htmlCerrado() : '';
  if (info.sesiones.length) h += info.sesiones.map(s => htmlSesion(s, info.iso)).join('');
  if (info.extras.length) {
    if (info.sesiones.length) h += '<p class="sub-h">Además</p>';
    h += info.extras.map(htmlActividad).join('');
  }
  if (!info.sesiones.length && !info.extras.length) h += `<p class="vacio">${info.origen === 'nada' ? 'Nada registrado.' : 'Nada programado.'}</p>`;
  if (info.nota) h += `<p class="nota">${esc(info.nota)}</p>`;
  if (info.registro) h += `<p class="registro"><span>TÚ</span>${esc(info.registro)}</p>`;
  return h;
}

/* ============================================================
   VISTA PLAN
   ============================================================ */
function pintarCuenta() {
  const el = $('cuenta');
  const o = (plan.objetivos || []).filter(x => x.fecha >= hoy && !x.sinCuenta).sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
  if (!o) { el.hidden = true; return; }
  const n = entre(hoy, o.fecha);
  const c = esc((o.corto || '').toUpperCase()) + (o.estado === 'por decidir' ? '?' : '');
  el.innerHTML = n === 0
    ? `<span class="n">HOY</span><span class="l">${c}</span>`
    : `<span class="n">${n}</span><span class="l">${n === 1 ? 'DÍA' : 'DÍAS'} · ${c}</span>`;
  el.hidden = false;
}
function pintarAviso() {
  $('aviso').textContent = plan.aviso || '';
  $('aviso').hidden = !plan.aviso;
}
function pintarDupla() {
  const manana = sumar(hoy, 1);
  $('dupla').innerHTML =
    `<article class="card hoy" aria-label="Hoy">
      <div class="kick"><span>HOY</span><span class="fecha">${largo(hoy)}</span></div>
      ${htmlCuerpo(dia(hoy))}
    </article>
    <article class="card manana" aria-label="Mañana">
      <div class="kick"><span>MAÑANA</span><span class="fecha">${largo(manana)}</span></div>
      ${htmlCuerpo(dia(manana))}
    </article>`;
}
function pintarSemana() {
  const l = lunesDe(hoy);
  $('semana').innerHTML = Array.from({ length: 7 }, (_, i) => {
    const iso = sumar(l, i);
    const info = dia(iso);
    const f = fichas(info);
    const cls = ['sd', iso === hoy ? 'es-hoy' : '', iso < hoy ? 'pasado' : '', info.cerrado ? 'cerr' : ''].filter(Boolean).join(' ');
    const barras = f.map(x => `<i class="t-${x.t}${x.prov ? ' prov' : ''}"></i>`).join('');
    const abbr = f.length ? f[0].abbr + (f.length > 1 ? ` +${f.length - 1}` : '') : '—';
    const ok = f.length && f.some(x => x.hecho) ? ' ✓' : '';
    const cerr = info.cerrado ? ', gimnasio cerrado' : '';
    return `<button type="button" class="${cls}" data-iso="${iso}" aria-label="${esc(cap(largo(iso)))}${cerr}: ${esc(resumen(info))}">
      <span class="sd-ini">${INI[i]}</span>
      <span class="sd-num">${numDia(iso)}</span>
      <span class="sd-bar">${barras}</span>
      <span class="sd-abbr">${esc(abbr)}${ok}</span>
      ${f.length ? `<span class="sd-t">${esc(f[0].full)}</span>` : ''}
      ${info.cerrado ? '<span class="cerr-lbl">Cerrado</span>' : ''}
    </button>`;
  }).join('');
}
function pintarMes() {
  const [y, m] = mesVista.split('-').map(Number);
  $('hMes').textContent = `${cap(MESES[m - 1])} ${y}`;
  const desde = lunesDe(`${mesVista}-01`);
  const hasta = sumar(lunesDe(aISO(new Date(Date.UTC(y, m, 0)))), 6);
  let html = INI.map(x => `<div class="mh" aria-hidden="true">${x}</div>`).join('');
  for (let iso = desde; iso <= hasta; iso = sumar(iso, 1)) {
    const info = dia(iso);
    const f = fichas(info);
    const cls = ['md', iso.slice(0, 7) !== mesVista ? 'fuera' : '', iso === hoy ? 'es-hoy' : '', iso < hoy ? 'pasado' : '', info.cerrado ? 'cerr' : ''].filter(Boolean).join(' ');
    const chips = f.slice(0, 2).map(x =>
      `<span class="mc t-${x.t}${x.prov ? ' prov' : ''}${x.hecho ? ' hecho' : ''}${x.falta ? ' falta' : ''}"><span class="mc-a">${esc(x.abbr)}</span><span class="mc-f">${esc(x.full)}</span></span>`).join('');
    const mas = f.length > 2 ? `<span class="mas">+${f.length - 2}</span>` : '';
    const punto = info.nota || info.registro ? '<span class="pto" aria-hidden="true"></span>' : '';
    const cerr = info.cerrado ? '<span class="cerr-lbl">Cerrado</span>' : '';
    const txt = (info.cerrado ? 'Gimnasio cerrado. ' : '') + resumen(info);
    html += `<button type="button" class="${cls}" data-iso="${iso}" title="${esc(txt)}" aria-label="${esc(cap(largo(iso)))}: ${esc(txt)}">
      <span class="md-num">${numDia(iso)}</span>${chips}${mas}${cerr}${punto}
    </button>`;
  }
  $('mes').innerHTML = html;
}
function pintarLeyenda() {
  const orden = ['carrera', 'boxeo', 'bici', 'fuerza', 'fisio', 'flexible', 'descanso', 'objetivo'];
  $('leyenda').innerHTML = orden.map(t =>
    `<span class="mc t-${t}">${TIPOS[t].abbr}</span><span class="ley-lbl">${TIPOS[t].lbl}</span>`).join('') +
    '<span class="mc t-carrera hecho">RUN</span><span class="ley-lbl">Hecho</span>' +
    '<span class="mc prov t-carrera">RUN</span><span class="ley-lbl">Provisional</span>' +
    ((plan.cerrado?.dias || []).length ? '<span class="ley-cerr" aria-hidden="true"></span><span class="ley-lbl">Gimnasio cerrado (sin boxeo)</span>' : '');
}
function pintarObjetivos() {
  const lista = (plan.objetivos || []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
  $('objetivos').innerHTML = lista.map(o => {
    const n = entre(hoy, o.fecha);
    const cls = ['obj', n < 0 ? 'pasado' : '', o.estado === 'por decidir' ? 'dudosa' : ''].filter(Boolean).join(' ');
    const cifra = n < 0 ? '✓' : n === 0 ? 'HOY' : String(n);
    const sub = n > 0 ? (n === 1 ? 'día' : 'días') : '';
    const linea = [cap(largo(o.fecha)), o.hora, o.lugar].filter(Boolean).map(esc).join(' · ');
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
        ${o.estado ? `<span class="obj-est">${esc(o.estado)}</span>` : ''}
        <span class="obj-nom">${esc(o.nombre)}</span>
        <span class="obj-lin">${linea}</span>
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
  const txt = `Plan: ${esc(pl)} · Datos de COROS y Hevy: ${esc(da)}<br>¿Cambios? Díselos a Claude en el chat.`;
  $('pie').innerHTML = txt;
  $('pieDatos').innerHTML = txt;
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
  pintarCuenta(); pintarAviso(); pintarDupla(); pintarSemana(); pintarMes(); pintarLeyenda(); pintarObjetivos(); pintarPie();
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

function pintarSemanaNumeros() {
  const l = lunesDe(hoy);
  const v = horasSemana(l);
  const total = Object.values(v).reduce((a, b) => a + b, 0);
  // cumplimiento: sesiones entrenables del plan hasta ayer (o hasta lo importado)
  let prog = 0, hechas = 0;
  for (let i = 0; i < 7; i++) {
    const iso = sumar(l, i);
    if (iso > hoy) break;
    for (const s of dia(iso).sesiones) {
      const t = tipo(s.tipo);
      if (!ENTRENO.has(t) && t !== 'objetivo') continue;
      if (s.provisional) continue;
      if (iso === hoy && s.estado !== 'hecho') continue;  // hoy aún no cuenta si no está hecho
      prog++; if (s.estado === 'hecho') hechas++;
    }
  }
  $('semNum').innerHTML = `
    <div class="kpis">
      <div class="kpi"><span class="kpi-n">${total ? hm(total) : '0h'}</span><span class="kpi-l">entrenado</span></div>
      <div class="kpi"><span class="kpi-n">${prog ? `${hechas}<small>/${prog}</small>` : '—'}</span><span class="kpi-l">${prog ? 'sesiones del plan hechas' : 'aún no hay sesiones del plan que contar'}</span></div>
    </div>
    <div class="reparto">${DEPORTES.map(d => `<span class="rep"><i style="background:${d.color}"></i>${d.nombre} <b>${v[d.clave] ? hm(v[d.clave]) : '—'}</b></span>`).join('')}</div>
    <p class="expl">Semana del ${corta(l)} al ${corta(sumar(l, 6))}.${fechaDatos && fechaDatos <= hoy ? ` Datos hasta el ${corta(sumar(fechaDatos, -1))}.` : ''}</p>`;
}

function pintarHoras() {
  const l0 = lunesDe(hoy);
  const semanas = Array.from({ length: 8 }, (_, i) => sumar(l0, -7 * (7 - i)));
  const filas = semanas.map(l => ({ etiqueta: corta(l), titulo: `Semana del ${corta(l)}`, valores: horasSemana(l), actual: l === l0 }));
  $('legHoras').innerHTML = DEPORTES.map(d => `<span class="rep"><i style="background:${d.color}"></i>${d.nombre}</span>`).join('');
  barrasApiladas($('gHoras'), { datos: filas, series: DEPORTES, fmtValor: hm, fmtEje: t => `${t}h` });
  $('tHoras').innerHTML = `<table><thead><tr><th>Semana</th>${DEPORTES.map(d => `<th>${d.nombre}</th>`).join('')}<th>Total</th></tr></thead><tbody>` +
    filas.map(f => {
      const tot = DEPORTES.reduce((s, d) => s + (f.valores[d.clave] || 0), 0);
      return `<tr><td>${f.etiqueta}</td>${DEPORTES.map(d => `<td>${f.valores[d.clave] ? hm(f.valores[d.clave]) : '—'}</td>`).join('')}<td><b>${tot ? hm(tot) : '—'}</b></td></tr>`;
    }).join('') + '</tbody></table>';
}

const ESTADO_CARGA = { Optimized: 'optimizada', Maintaining: 'mantenimiento', Performance: 'rendimiento', Decreasing: 'descendiendo', Excessive: 'excesiva', Overreaching: 'excesiva' };
function pintarCarga() {
  const c = (datos?.carga || []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (!c.length) { $('cargaTxt').textContent = 'Aún no hay datos de carga.'; $('gCarga').innerHTML = ''; return; }
  const u = c[c.length - 1];
  $('cargaTxt').innerHTML = `Relación de carga el ${corta(u.fecha)}: <b>${num(u.ratio, 2)}</b> · ${esc(ESTADO_CARGA[u.estado] || u.estado)} (COROS). Es la carga corta dividida entre la larga: por encima de 1 estás cargando más de lo habitual; por debajo, aflojando.`;
  const corta_ = { nombre: 'Corta', color: 'var(--ink)', puntos: c.map(x => ({ x: diaN(x.fecha), y: x.corta })) };
  const larga_ = { nombre: 'Larga', color: '#8a8a90', guiones: true, puntos: c.map(x => ({ x: diaN(x.fecha), y: x.larga })) };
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

function pintar10K() {
  const obj = (plan.objetivos || []).find(o => /10k/i.test(o.corto || o.nombre || '') && o.fecha >= hoy) || (plan.objetivos || []).find(o => /10k/i.test(o.corto || ''));
  const meta = obj?.meta_s;
  const forma = (datos?.forma || []).filter(f => f.p10k_s).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const u = forma[forma.length - 1];
  let hero = '';
  if (u) {
    const margen = meta ? meta[0] - u.p10k_s : null;
    hero = `<div class="kpis">
        <div class="kpi"><span class="kpi-n">${mmss(u.p10k_s)}</span><span class="kpi-l">predicción COROS</span></div>
        ${meta ? `<div class="kpi"><span class="kpi-n">${mmss(meta[0])}–${mmss(meta[1])}</span><span class="kpi-l">tu objetivo</span></div>` : ''}
      </div>
      ${margen !== null ? `<p class="expl">${margen >= 0 ? `COROS te da <b>${mmss(margen)}</b> de margen sobre ${mmss(meta[0])}.` : `COROS te ve <b>${mmss(-margen)}</b> por encima de ${mmss(meta[0])}.`} La predicción sale del pulso y del VO2max; las piernas para aguantar 10 km se ganan corriendo.</p>` : ''}`;
  } else {
    hero = '<p class="vacio">Aún no hay predicción de COROS.</p>';
  }
  $('pred').innerHTML = hero;
  if (u) {
    lineas($('gPred'), {
      series: [{ nombre: 'Predicción 10K', color: 'var(--ink)', puntos: forma.map(f => ({ x: diaN(f.fecha), y: f.p10k_s })) }],
      banda: meta ? { y0: meta[0], y1: meta[1], etiqueta: 'Objetivo' } : null,
      invertir: true, marcadores: true, alto: 170, tiempo: true,
      fmtY: t => mmss(t), fmtX: n => corta(deDiaN(n)),
      fmtTip: (n, filas) => `<b>${esc(cap(largo(deDiaN(n))))}</b><span>Predicción ${mmss(filas[0].p.y)}</span>`
    });
    $('predNota').textContent = forma.length < 2 ? 'La evolución se irá dibujando con cada actualización (cada 3 días).' : '';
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
  let txtR = `Cada punto es un rodaje fácil (pulso medio entre ${PULSO_FACIL[0]} y ${PULSO_FACIL[1]}). Más arriba = más rápido con el mismo esfuerzo, o sea, mejor forma. La línea discontinua es la media de los últimos 5, para ver la tendencia sin el ruido de cada día (calor, cansancio, cuestas).`;
  const iUlt = runs.length - 1, objetivo = diaN(ult.fecha) - 90;
  let iAnt = -1;
  for (let i = 4; i < iUlt; i++) if (diaN(runs[i].fecha) <= objetivo) iAnt = i;
  if (runs.length >= 5) {
    const ahora = media5[iUlt].y;
    txtR += ` Ahora tu media es <b>${mmss(ahora)}/km</b>`;
    if (iAnt >= 0) {
      const dif = Math.round(media5[iAnt].y - ahora);
      txtR += dif >= 5 ? `; hace unos 3 meses era ${mmss(media5[iAnt].y)}/km: vas <b>${dif} s/km más rápido</b> al mismo pulso.`
        : dif <= -5 ? `; hace unos 3 meses era ${mmss(media5[iAnt].y)}/km: vas ${-dif} s/km más lento al mismo pulso (el calor y correr poco lo empeoran).`
        : `, prácticamente igual que hace 3 meses.`;
    } else txtR += '.';
  }
  $('ritmoTxt').innerHTML = txtR;
  $('legRitmo').innerHTML = `<span class="rep"><i style="background:${DEPORTES[0].color}"></i>Cada rodaje</span><span class="rep"><i class="guion" style="background:var(--ink)"></i>Media de los últimos 5</span>`;
  lineas($('gRitmo'), {
    series: [
      { nombre: 'Ritmo', color: DEPORTES[0].color, puntos: runs.map(a => ({ x: diaN(a.fecha), y: a.ritmo_s_km, a })) },
      { nombre: 'Media de 5', color: 'var(--ink)', guiones: true, sinMarcas: true, puntos: media5 }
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
const AVISO = '#fbb315';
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
  $('legKm').innerHTML = filas.some(f => f.sube)
    ? `<span class="rep"><i style="background:${DEPORTES[0].color}"></i>Km</span><span class="rep"><i style="background:${AVISO}"></i>▲ Subida fuerte</span>` : '';
  barrasApiladas($('gKm'), { datos: filas, series, fmtValor: v => `${num(v, 1)} km`, fmtEje: t => `${t}` });
  const act = filas[filas.length - 1], ant = filas[filas.length - 2];
  let txt = `Cada barra son los km que corriste esa semana. Esta semana llevas <b>${num(act.v, 1)} km</b>; la pasada, ${num(ant.v, 1)} km.`;
  if (act.sube) txt += ` <span class="st-warn">Esta semana es una subida fuerte</span>: vigila gemelos y Aquiles.`;
  txt += ` Una barra amarilla con ▲ es una semana en la que subiste de golpe (más de un 30 % y 5 km sobre la anterior): es cuando más sufren los tendones. Subir poco a poco es lo que evita lesiones.`;
  $('kmTxt').innerHTML = txt;
  $('tKm').innerHTML = '<table><thead><tr><th>Semana</th><th>Km</th><th>Cambio</th></tr></thead><tbody>' +
    filas.map(f => `<tr><td>${f.etiqueta}</td><td>${f.v ? num(f.v, 1) : '—'}</td><td>${f.prev ? `${f.v >= f.prev ? '+' : ''}${num(f.v - f.prev, 1)} km` : '—'}${f.sube ? ' ▲' : ''}</td></tr>`).join('') +
    '</tbody></table>';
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
    <p class="expl">${obj ? `Tocaba ${mmss(obj[0])}–${mmss(obj[1])}/km (franja verde) · <b>${dentro} de ${s.reps.length}</b> dentro · ` : ''}media ${mmss(media)}/km${!obj ? refDe(s) : ''}</p>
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
    $('fzaSel').innerHTML = ''; $('gFza').innerHTML = ''; $('tFza').innerHTML = '';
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
    $('fzaTxt').innerHTML = `Cada punto es el peso de tu serie más pesada ese día (toca otro ejercicio arriba para cambiar). Si la línea sube, estás más fuerte. La última vez: <b>${num(ult.y, 1)} kg × ${ult.e.reps_kg}</b> (${corta(ult.fecha)}); tu máximo del último año: ${num(mejor.y, 1)} kg × ${mejor.e.reps_kg} (${corta(mejor.fecha)}).`;
    $('tFza').innerHTML = '<table><thead><tr><th>Día</th><th>Peso × reps</th><th>Series</th></tr></thead><tbody>' +
      pts.slice().reverse().map(p => `<tr><td>${corta(p.fecha)}</td><td>${num(p.y, 1)} kg × ${p.e.reps_kg}</td><td>${p.e.series}</td></tr>`).join('') + '</tbody></table>';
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
  $('fisio').innerHTML = `<p class="expl">Cada cuadrado es una semana desde que empezaste este bloque (${corta(lIni)}); relleno si esa semana hiciste los ejercicios del fisio al menos una vez. Los has hecho <b>${n} de ${semanas.length} semanas</b>. Al tendón lo protege la constancia, no la cantidad: lo ideal es que no haya huecos.</p>
    <div class="fisio">${semanas.map(l => `<i class="${[hechas.has(l) ? 'si' : '', l === l0 ? 'ahora' : ''].join(' ')}" title="${esc(`Semana del ${corta(l)}: ${hechas.has(l) ? 'sí' : 'no'}`)}"></i>`).join('')}</div>`;
}
$('fzaSel').addEventListener('click', e => {
  const b = e.target.closest('[data-ej]');
  if (!b) return;
  fzaSel = b.dataset.ej;
  pintarFuerza();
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
  $('marcas').innerHTML = `<p class="expl">Tu mejor tiempo en cada distancia. Si lo bates en una carrera del plan, se actualiza solo.</p><div class="marcas">${marcas.map(m => {
    const dist = DIST_PRUEBA[m.prueba];
    return `<div class="marca">
      <p class="marca-p">${esc(m.prueba)}${m.nueva ? '<span class="marca-nueva">NUEVA</span>' : ''}</p>
      <p class="marca-t">${mmss(m.tiempo_s)}</p>
      <p class="marca-d">${dist ? `${mmss(m.tiempo_s / dist)}/km · ` : ''}${esc(corta(m.fecha))} ${m.fecha.slice(0, 4)}${m.nombre ? ` · ${esc(m.nombre)}` : ''}</p>
      ${m.reloj ? `<p class="marca-d">Tiempo del reloj${m.anterior ? `; antes ${mmss(m.anterior)}` : ''}. Pásame el oficial y lo cambio.</p>` : ''}
    </div>`;
  }).join('')}</div>`;
}

/* ---------- Tu año ---------- */
function pintarAnio() {
  const y = hoy.slice(0, 4);
  $('hAnio').textContent = `Tu ${y}`;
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
  $('anio').innerHTML = `
    <div class="kpis">
      <div class="kpi"><span class="kpi-n">${Math.round(horas)}<small>h</small></span><span class="kpi-l">entrenando en total</span></div>
      <div class="kpi"><span class="kpi-n">${dias.size}<small>/${transcurridos}</small></span><span class="kpi-l">días entrenados de los que van de año</span></div>
      <div class="kpi"><span class="kpi-n">${num(por.carrera.km, 0)}<small>km</small></span><span class="kpi-l">corriendo</span></div>
      <div class="kpi"><span class="kpi-n">${racha}<small>días</small></span><span class="kpi-l">seguidos entrenando, tu mejor racha</span></div>
    </div>
    <table class="tabla-anio"><thead><tr><th>Deporte</th><th>Sesiones</th><th>Horas</th><th>Km</th></tr></thead><tbody>
      ${DEPORTES.map(d => { const p = por[d.clave]; return `<tr><td><span class="rep"><i style="background:${d.color}"></i>${d.nombre}</span></td><td>${p.n || '—'}</td><td>${p.h ? hm(p.h) : '—'}</td><td>${p.km ? num(p.km, 0) : '—'}</td></tr>`; }).join('')}
    </tbody></table>
    <p class="expl">${larga ? `Salida más larga: <b>${num(larga.distancia_km, 1)} km</b> (${corta(larga.fecha)}).` : ''}${semMax ? ` Semana con más horas: la del ${corta(semMax[0])}, ${hm(semMax[1])}.` : ''}</p>`;

  // Mapa de constancia: 12 meses, un cuadrado por día
  $('legMapa').innerHTML = DEPORTES.map(d => `<span class="rep"><i style="background:${d.color}"></i>${d.nombre}</span>`).join('') +
    '<span class="rep"><i style="background:#e1e1e4"></i>Sin entreno</span>';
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

function pintarDatos() {
  if ($('vDatos').hidden) return;          // los gráficos necesitan ancho real
  if (!datos) { $('semNum').innerHTML = '<p class="vacio">No he podido cargar los datos.</p>'; return; }
  pintarSemanaNumeros(); pintarHoras(); pintarKm(); pintarCarga(); pintar10K(); pintarSeries(); pintarFuerza(); pintarMarcas(); pintarAnio(); pintarPie();
}

/* ---------- Pestañas ---------- */
function irA(vista) {
  const datosV = vista === 'datos';
  $('vPlan').hidden = datosV; $('vDatos').hidden = !datosV;
  $('tPlan').setAttribute('aria-selected', String(!datosV));
  $('tDatos').setAttribute('aria-selected', String(datosV));
  if (location.hash !== (datosV ? '#datos' : '')) history.replaceState(null, '', datosV ? '#datos' : location.pathname);
  window.scrollTo(0, 0);
  if (datosV) pintarDatos();
}
$('tPlan').addEventListener('click', () => irA('plan'));
$('tDatos').addEventListener('click', () => irA('datos'));
let rz;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(pintarDatos, 150); });

/* ---------- Ficha de un día ---------- */
const ficha = $('ficha');
let fichaIso = null;
function abrir(iso) {
  fichaIso = iso;
  const info = dia(iso);
  $('fichaTit').textContent = cap(largo(iso)) + (iso === hoy ? ' · hoy' : '');
  const origen = info.origen === 'dia' ? 'Ajustado para este día.' : info.origen === 'semana' ? 'Semana tipo.' : '';
  $('fichaCuerpo').innerHTML = htmlCuerpo(info) + (origen ? `<p class="origen">${origen}</p>` : '');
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
  hechos = nuevos;
  pintarPlan(); pintarDatos();
  if (ficha.open) abrir(fichaIso);
});

/* ---------- Mes ---------- */
const moverMes = n => {
  const [y, m] = mesVista.split('-').map(Number);
  mesVista = aISO(new Date(Date.UTC(y, m - 1 + n, 1))).slice(0, 7);
  pintarMes();
};
$('mesAnt').addEventListener('click', () => moverMes(-1));
$('mesSig').addEventListener('click', () => moverMes(1));
$('mesHoy').addEventListener('click', () => { mesVista = hoy.slice(0, 7); pintarMes(); });

/* ---------- Arranque y refresco ---------- */
async function refrescar() {
  const [p, d, h] = await Promise.allSettled([cargar('plan.json'), cargar('datos.json'), leerHechos()]);
  const cambioDia = hoyISO() !== hoy;
  if (cambioDia) { hoy = hoyISO(); mesVista = hoy.slice(0, 7); }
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
    irA(location.hash === '#datos' ? 'datos' : 'plan');
  } else {
    $('dupla').innerHTML = '<p class="vacio">No he podido cargar el plan. Revisa la conexión y recarga.</p>';
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && plan) refrescar().catch(() => {}); });
  setInterval(() => { if (plan) refrescar().catch(() => {}); }, 10 * 60 * 1000);
})();
