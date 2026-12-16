/* Calendario de entreno + datos.
   Lee plan.json y datos.json del propio servidor y de GitHub (raw) a la vez y
   se queda con la copia más reciente de cada uno ("actualizado"): así un push
   se ve en minutos aunque Coolify tarde en redesplegar. Sin dependencias. */

import { barrasApiladas, lineas } from './graficos.js';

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
function dia(iso) {
  const d = plan.dias?.[iso] || {};
  let base, origen;
  if (Array.isArray(d.sesiones)) { base = d.sesiones; origen = 'dia'; }
  else if (enPlan(iso)) { base = plan.semanaTipo?.[CLAVES[diaSem(iso)]] || []; origen = 'semana'; }
  else { base = []; origen = 'nada'; }

  const acts = actsPorDia.get(iso) || [];
  const usadas = new Set();
  const cubierto = !!fechaDatos && iso < fechaDatos;
  const sesiones = base.map(s0 => {
    const s = { ...s0 };
    const t = tipo(s.tipo);
    if (s.estado || t === 'descanso') return s;
    const encaja = a => (t === 'objetivo' ? a.tipo === 'carrera'
      : t === 'flexible' ? ENTRENO.has(a.tipo) && a.tipo !== 'boxeo'
      : a.tipo === t);
    const a = acts.find(x => !usadas.has(x) && encaja(x));
    if (a) { usadas.add(a); s.estado = 'hecho'; s.dato = datoDe(a); }
    else if (cubierto && iso < hoy && t !== 'flexible' && !s.provisional) s.falta = true;
    return s;
  });
  const extras = acts.filter(a => !usadas.has(a));
  return { iso, sesiones, extras, nota: d.nota, registro: d.registro, origen };
}
const resumen = info => {
  const t = info.sesiones.map(s => s.titulo || lblDe(s)).concat(info.extras.map(tituloDe));
  return t.length ? t.join(', ') : 'nada';
};
/* Fichas pequeñas para semana y mes: lo planificado + lo hecho fuera de plan */
const fichas = info => info.sesiones.map(s => ({ t: tipo(s.tipo), abbr: abbrDe(s), full: s.titulo || lblDe(s), prov: s.provisional, hecho: s.estado === 'hecho', falta: s.falta }))
  .concat(info.extras.filter(a => ENTRENO.has(a.tipo)).map(a => ({ t: a.tipo, abbr: TIPOS[a.tipo].abbr, full: tituloDe(a), hecho: true })));

/* ---------- Piezas ---------- */
function htmlSesion(s) {
  const t = tipo(s.tipo);
  const cls = ['ses', `t-${t}`, s.provisional ? 'prov' : '', s.falta ? 'falta' : ''].filter(Boolean).join(' ');
  const estado = s.estado === 'hecho' ? '<span class="est ok">✓ Hecho</span>'
    : s.estado === 'saltado' ? '<span class="est no">Saltado</span>'
    : s.falta ? '<span class="est no">Sin registro</span>' : '';
  return `<div class="${cls}">
    <div class="ses-top">
      <span class="chip">${esc(lblDe(s))}</span>
      ${s.hora ? `<span class="hora">${esc(s.hora)}</span>` : ''}
      ${s.provisional ? '<span class="prov-lbl">Provisional</span>' : ''}
      ${estado}
    </div>
    <h3>${esc(s.titulo || lblDe(s))}</h3>
    ${s.detalle ? `<p class="det">${esc(s.detalle)}</p>` : ''}
    ${(s.bloques || []).map(htmlBloque).join('')}
    ${s.pulso ? `<p class="pulso"><b>${esc(s.pulso)}</b> ppm</p>` : ''}
    ${s.dato ? `<p class="dato">${esc(s.dato)}</p>` : ''}
  </div>`;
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
  let h = '';
  if (info.sesiones.length) h += info.sesiones.map(htmlSesion).join('');
  if (info.extras.length) {
    if (info.sesiones.length) h += '<p class="sub-h">Además</p>';
    h += info.extras.map(htmlActividad).join('');
  }
  if (!h) h = `<p class="vacio">${info.origen === 'nada' ? 'Nada registrado.' : 'Nada programado.'}</p>`;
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
    const cls = ['sd', iso === hoy ? 'es-hoy' : '', iso < hoy ? 'pasado' : ''].filter(Boolean).join(' ');
    const barras = f.map(x => `<i class="t-${x.t}${x.prov ? ' prov' : ''}"></i>`).join('');
    const abbr = f.length ? f[0].abbr + (f.length > 1 ? ` +${f.length - 1}` : '') : '—';
    const ok = f.length && f.some(x => x.hecho) ? ' ✓' : '';
    return `<button type="button" class="${cls}" data-iso="${iso}" aria-label="${esc(cap(largo(iso)))}: ${esc(resumen(info))}">
      <span class="sd-ini">${INI[i]}</span>
      <span class="sd-num">${numDia(iso)}</span>
      <span class="sd-bar">${barras}</span>
      <span class="sd-abbr">${esc(abbr)}${ok}</span>
      ${f.length ? `<span class="sd-t">${esc(f[0].full)}</span>` : ''}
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
    const cls = ['md', iso.slice(0, 7) !== mesVista ? 'fuera' : '', iso === hoy ? 'es-hoy' : '', iso < hoy ? 'pasado' : ''].filter(Boolean).join(' ');
    const chips = f.slice(0, 2).map(x =>
      `<span class="mc t-${x.t}${x.prov ? ' prov' : ''}${x.hecho ? ' hecho' : ''}${x.falta ? ' falta' : ''}"><span class="mc-a">${esc(x.abbr)}</span><span class="mc-f">${esc(x.full)}</span></span>`).join('');
    const mas = f.length > 2 ? `<span class="mas">+${f.length - 2}</span>` : '';
    const punto = info.nota || info.registro ? '<span class="pto" aria-hidden="true"></span>' : '';
    html += `<button type="button" class="${cls}" data-iso="${iso}" title="${esc(resumen(info))}" aria-label="${esc(cap(largo(iso)))}: ${esc(resumen(info))}">
      <span class="md-num">${numDia(iso)}</span>${chips}${mas}${punto}
    </button>`;
  }
  $('mes').innerHTML = html;
}
function pintarLeyenda() {
  const orden = ['carrera', 'boxeo', 'bici', 'fuerza', 'flexible', 'descanso', 'objetivo'];
  $('leyenda').innerHTML = orden.map(t =>
    `<span class="mc t-${t}">${TIPOS[t].abbr}</span><span class="ley-lbl">${TIPOS[t].lbl}</span>`).join('') +
    '<span class="mc t-carrera hecho">RUN</span><span class="ley-lbl">Hecho</span>' +
    '<span class="mc prov t-carrera">RUN</span><span class="ley-lbl">Provisional</span>';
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
    </button>${htmlEnlaces}</div>`;
  }).join('') || '<p class="vacio">Sin carreras a la vista.</p>';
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
  $('ritmoTxt').innerHTML = `Mismo pulso, más rápido = mejor forma. Último: <b>${mmss(ult.ritmo_s_km)}/km</b> a ${ult.fc_media} ppm (${corta(ult.fecha)}).`;
  lineas($('gRitmo'), {
    series: [{ nombre: 'Ritmo', color: DEPORTES[0].color, puntos: runs.map(a => ({ x: diaN(a.fecha), y: a.ritmo_s_km, a })) }],
    invertir: true, marcadores: true, tiempo: true,
    fmtY: t => mmss(t), fmtX: n => corta(deDiaN(n)),
    fmtTip: (n, filas) => {
      const a = filas[0].p.a;
      return `<b>${esc(cap(largo(a.fecha)))}</b><span>${mmss(a.ritmo_s_km)}/km · ${a.fc_media} ppm</span><span>${num(a.distancia_km, 2)} km</span>`;
    }
  });
}

function pintarDatos() {
  if ($('vDatos').hidden) return;          // los gráficos necesitan ancho real
  if (!datos) { $('semNum').innerHTML = '<p class="vacio">No he podido cargar los datos.</p>'; return; }
  pintarSemanaNumeros(); pintarHoras(); pintarCarga(); pintar10K(); pintarPie();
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
function abrir(iso) {
  const info = dia(iso);
  $('fichaTit').textContent = cap(largo(iso)) + (iso === hoy ? ' · hoy' : '');
  const origen = info.origen === 'dia' ? 'Ajustado para este día.' : info.origen === 'semana' ? 'Semana tipo.' : '';
  $('fichaCuerpo').innerHTML = htmlCuerpo(info) + (origen ? `<p class="origen">${origen}</p>` : '');
  ficha.showModal();
}
$('fichaCerrar').addEventListener('click', () => ficha.close());
ficha.addEventListener('click', e => { if (e.target === ficha) ficha.close(); });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-iso]');
  if (b && !ficha.contains(b)) abrir(b.dataset.iso);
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
  const [p, d] = await Promise.allSettled([cargar('plan.json'), cargar('datos.json')]);
  const cambioDia = hoyISO() !== hoy;
  if (cambioDia) { hoy = hoyISO(); mesVista = hoy.slice(0, 7); }
  let cambio = cambioDia;
  if (p.status === 'fulfilled' && marca(p.value) !== marca(plan)) { plan = p.value; cambio = true; }
  if (d.status === 'fulfilled' && marca(d.value) !== marca(datos)) { datos = d.value; prepararDatos(); cambio = true; }
  if (cambio && plan) { pintarPlan(); pintarDatos(); }
}

(async () => {
  const [p, d] = await Promise.allSettled([cargar('plan.json'), cargar('datos.json')]);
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
