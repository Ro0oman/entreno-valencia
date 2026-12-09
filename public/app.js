/* Calendario de entreno.
   Lee plan.json del propio servidor y de GitHub (raw) a la vez y se queda con el
   más reciente por "actualizado": así un push se ve en minutos aunque Coolify
   tarde en redesplegar. Sin dependencias. */

const RAW = 'https://raw.githubusercontent.com/Ro0oman/entreno-valencia/main/public/plan.json';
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
  otro:     { lbl: 'Otro',     abbr: '+' }
};
const tipo = t => (TIPOS[t] ? t : 'otro');
const abbrDe = s => (tipo(s.tipo) === 'objetivo' ? (s.corto || TIPOS.objetivo.abbr) : TIPOS[tipo(s.tipo)].abbr);
const lblDe = s => (tipo(s.tipo) === 'objetivo' ? (s.corto || TIPOS.objetivo.lbl) : TIPOS[tipo(s.tipo)].lbl);

/* ---------- Fechas: 'YYYY-MM-DD' y aritmética en UTC (sin sustos con el horario de verano) ---------- */
const hoyISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const aFecha = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const aISO = f => f.toISOString().slice(0, 10);
const sumar = (iso, n) => { const f = aFecha(iso); f.setUTCDate(f.getUTCDate() + n); return aISO(f); };
const diaSem = iso => (aFecha(iso).getUTCDay() + 6) % 7; // 0 = lunes
const lunesDe = iso => sumar(iso, -diaSem(iso));
const entre = (a, b) => Math.round((aFecha(b) - aFecha(a)) / 864e5);
const numDia = iso => aFecha(iso).getUTCDate();
const largo = iso => `${DIAS[diaSem(iso)]} ${numDia(iso)} ${MES3[aFecha(iso).getUTCMonth()]}`;
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);

let plan = null;
let hoy = hoyISO();
let mesVista = hoy.slice(0, 7); // 'YYYY-MM'

/* ---------- Carga ---------- */
async function pedir(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
const marca = p => Date.parse(p?.actualizado) || 0;

async function cargar() {
  const res = await Promise.allSettled([pedir('plan.json'), pedir(RAW)]);
  const buenos = res.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!buenos.length) throw new Error('sin plan');
  buenos.sort((a, b) => marca(b) - marca(a));
  return buenos[0];
}

/* ---------- Qué toca un día ----------
   1) Si plan.dias[fecha] trae "sesiones", mandan esas.
   2) Si no, y la fecha está dentro del plan, la semana tipo.
   La nota y el registro del día se muestran en cualquier caso. */
function dia(iso) {
  const d = plan.dias?.[iso] || {};
  if (Array.isArray(d.sesiones)) return { iso, sesiones: d.sesiones, nota: d.nota, registro: d.registro, origen: 'dia' };
  const enPlan = !!plan.inicio && iso >= plan.inicio && (!plan.fin || iso <= plan.fin);
  const sesiones = enPlan ? (plan.semanaTipo?.[CLAVES[diaSem(iso)]] || []) : [];
  return { iso, sesiones, nota: d.nota, registro: d.registro, origen: enPlan ? 'semana' : 'nada' };
}
const resumen = info => (info.sesiones.length ? info.sesiones.map(s => s.titulo || lblDe(s)).join(', ') : 'nada programado');

/* ---------- Piezas ---------- */
function htmlSesion(s) {
  const t = tipo(s.tipo);
  const cls = ['ses', `t-${t}`, s.provisional ? 'prov' : '', s.estado ? `e-${s.estado}` : ''].filter(Boolean).join(' ');
  const estado = s.estado === 'hecho' ? '<span class="est ok">✓ Hecho</span>'
    : s.estado === 'saltado' ? '<span class="est no">Saltado</span>' : '';
  return `<div class="${cls}">
    <div class="ses-top">
      <span class="chip">${esc(lblDe(s))}</span>
      ${s.hora ? `<span class="hora">${esc(s.hora)}</span>` : ''}
      ${s.provisional ? '<span class="prov-lbl">Provisional</span>' : ''}
      ${estado}
    </div>
    <h3>${esc(s.titulo || lblDe(s))}</h3>
    ${s.detalle ? `<p class="det">${esc(s.detalle)}</p>` : ''}
    ${s.pulso ? `<p class="pulso"><b>${esc(s.pulso)}</b> ppm</p>` : ''}
    ${s.dato ? `<p class="dato">${esc(s.dato)}</p>` : ''}
  </div>`;
}

function htmlExtras(info) {
  return (info.nota ? `<p class="nota">${esc(info.nota)}</p>` : '') +
    (info.registro ? `<p class="registro"><span>TÚ</span>${esc(info.registro)}</p>` : '');
}

function htmlCuerpo(info) {
  const vacio = info.origen === 'nada' ? 'Sin plan para este día.' : 'Nada programado.';
  return (info.sesiones.length ? info.sesiones.map(htmlSesion).join('') : `<p class="vacio">${vacio}</p>`) + htmlExtras(info);
}

/* ---------- Pintado ---------- */
function pintarCuenta() {
  const el = $('cuenta');
  const o = (plan.objetivos || []).filter(x => x.fecha >= hoy).sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
  if (!o) { el.hidden = true; return; }
  const n = entre(hoy, o.fecha);
  const corto = esc((o.corto || '').toUpperCase()) + (o.estado === 'por decidir' ? '?' : '');
  el.innerHTML = n === 0
    ? `<span class="n">HOY</span><span class="l">${corto}</span>`
    : `<span class="n">${n}</span><span class="l">${n === 1 ? 'DÍA' : 'DÍAS'} · ${corto}</span>`;
  el.hidden = false;
}

function pintarAviso() {
  const el = $('aviso');
  el.textContent = plan.aviso || '';
  el.hidden = !plan.aviso;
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
    const cls = ['sd', iso === hoy ? 'es-hoy' : '', iso < hoy ? 'pasado' : ''].filter(Boolean).join(' ');
    const barras = info.sesiones.map(s => `<i class="t-${tipo(s.tipo)}${s.provisional ? ' prov' : ''}"></i>`).join('');
    const primero = info.sesiones[0];
    const abbr = primero ? abbrDe(primero) + (info.sesiones.length > 1 ? ` +${info.sesiones.length - 1}` : '') : '—';
    const hecho = info.sesiones.length && info.sesiones.every(s => s.estado === 'hecho') ? ' ✓' : '';
    return `<button type="button" class="${cls}" data-iso="${iso}" aria-label="${esc(cap(largo(iso)))}: ${esc(resumen(info))}">
      <span class="sd-ini">${INI[i]}</span>
      <span class="sd-num">${numDia(iso)}</span>
      <span class="sd-bar">${barras}</span>
      <span class="sd-abbr">${esc(abbr)}${hecho}</span>
    </button>`;
  }).join('');
}

function pintarMes() {
  const [y, m] = mesVista.split('-').map(Number);
  $('hMes').textContent = `${cap(MESES[m - 1])} ${y}`;
  const desde = lunesDe(`${mesVista}-01`);
  const ultimo = aISO(new Date(Date.UTC(y, m, 0)));
  const hasta = sumar(lunesDe(ultimo), 6);
  let html = INI.map(x => `<div class="mh" aria-hidden="true">${x}</div>`).join('');
  for (let iso = desde; iso <= hasta; iso = sumar(iso, 1)) {
    const info = dia(iso);
    const cls = ['md', iso.slice(0, 7) !== mesVista ? 'fuera' : '', iso === hoy ? 'es-hoy' : '', iso < hoy ? 'pasado' : '']
      .filter(Boolean).join(' ');
    const chips = info.sesiones.slice(0, 2).map(s =>
      `<span class="mc t-${tipo(s.tipo)}${s.provisional ? ' prov' : ''}${s.estado === 'hecho' ? ' hecho' : ''}">${esc(abbrDe(s))}</span>`).join('');
    const mas = info.sesiones.length > 2 ? `<span class="mas">+${info.sesiones.length - 2}</span>` : '';
    const punto = info.nota || info.registro ? '<span class="pto" aria-hidden="true"></span>' : '';
    html += `<button type="button" class="${cls}" data-iso="${iso}" aria-label="${esc(cap(largo(iso)))}: ${esc(resumen(info))}">
      <span class="md-num">${numDia(iso)}</span>${chips}${mas}${punto}
    </button>`;
  }
  $('mes').innerHTML = html;
}

function pintarLeyenda() {
  const usados = new Set();
  for (const k of CLAVES) for (const s of plan.semanaTipo?.[k] || []) usados.add(tipo(s.tipo));
  for (const d of Object.values(plan.dias || {})) for (const s of d.sesiones || []) usados.add(tipo(s.tipo));
  const orden = Object.keys(TIPOS).filter(t => usados.has(t));
  $('leyenda').innerHTML = orden.map(t =>
    `<span class="mc t-${t}">${TIPOS[t].abbr}</span><span class="ley-lbl">${TIPOS[t].lbl}</span>`).join('') +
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
    return `<button type="button" class="${cls}" data-iso="${o.fecha}">
      <span class="obj-n">${cifra}<small>${sub}</small></span>
      <span class="obj-t">
        ${o.estado ? `<span class="obj-est">${esc(o.estado)}</span>` : ''}
        <span class="obj-nom">${esc(o.nombre)}</span>
        <span class="obj-lin">${linea}</span>
        ${o.meta ? `<span class="obj-meta">Objetivo: ${esc(o.meta)}</span>` : ''}
        ${o.nota ? `<span class="obj-nota">${esc(o.nota)}</span>` : ''}
      </span>
    </button>`;
  }).join('') || '<p class="vacio">Sin carreras a la vista.</p>';
}

function pintarPie() {
  const t = marca(plan);
  const cuando = t ? new Intl.DateTimeFormat('es-ES', {
    timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
  }).format(new Date(t)) : '—';
  $('pie').innerHTML = `Plan actualizado: ${esc(cuando)}<br>¿Cambios? Díselos a Claude en el chat.`;
}

function pintar() {
  pintarCuenta();
  pintarAviso();
  pintarDupla();
  pintarSemana();
  pintarMes();
  pintarLeyenda();
  pintarObjetivos();
  pintarPie();
}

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

/* ---------- Navegación del mes ---------- */
const moverMes = n => {
  const [y, m] = mesVista.split('-').map(Number);
  mesVista = aISO(new Date(Date.UTC(y, m - 1 + n, 1))).slice(0, 7);
  pintarMes();
};
$('mesAnt').addEventListener('click', () => moverMes(-1));
$('mesSig').addEventListener('click', () => moverMes(1));
$('mesHoy').addEventListener('click', () => { mesVista = hoy.slice(0, 7); pintarMes(); });

/* ---------- Arranque y refresco ----------
   Al volver a la pestaña (o cada 10 min) se recarga el plan y se recalcula "hoy":
   si la app se queda abierta de un día para otro, no se queda en ayer. */
async function refrescar() {
  try {
    const nuevo = await cargar();
    const cambioDia = hoyISO() !== hoy;
    if (cambioDia) { hoy = hoyISO(); mesVista = hoy.slice(0, 7); }
    if (cambioDia || marca(nuevo) !== marca(plan)) { plan = nuevo; pintar(); }
  } catch { /* sin red: se queda lo que hay */ }
}

(async () => {
  try {
    plan = await cargar();
    pintar();
  } catch {
    $('dupla').innerHTML = '<p class="vacio">No he podido cargar el plan. Revisa la conexión y recarga.</p>';
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && plan) refrescar(); });
  setInterval(() => { if (plan) refrescar(); }, 10 * 60 * 1000);
})();
