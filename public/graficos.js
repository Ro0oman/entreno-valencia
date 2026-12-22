/* Gráficos SVG a mano, sin librerías. Marcas finas, rejilla discreta, un solo
   eje Y por gráfico, y tooltip al tocar o pasar el ratón. Los textos van en
   tinta de texto, nunca en el color de la serie. */

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, padre) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, v);
  if (padre) padre.appendChild(n);
  return n;
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Escala lineal */
const escala = (d0, d1, r0, r1) => v => r0 + ((v - d0) / ((d1 - d0) || 1)) * (r1 - r0);

/* Marcas "bonitas" para el eje: 1, 2, 5 × 10^n */
function marcas(min, max, n = 4) {
  const paso0 = (max - min) / n || 1;
  const p = 10 ** Math.floor(Math.log10(paso0));
  const paso = [1, 2, 5, 10].map(m => m * p).find(s => s >= paso0) || paso0;
  const ini = Math.floor(min / paso) * paso, fin = Math.ceil(max / paso) * paso;
  const out = [];
  for (let v = ini; v <= fin + paso / 2; v += paso) out.push(+v.toFixed(6));
  return out;
}

/* Marcas para ejes de tiempo (segundos): pasos de 10 s, 15 s, 30 s, 1 min… */
function marcasTiempo(min, max, n = 4) {
  const paso0 = (max - min) / n || 1;
  const paso = [5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1800].find(s => s >= paso0) || 3600;
  const out = [];
  for (let v = Math.ceil(min / paso) * paso; v <= max; v += paso) out.push(v);
  return out;
}

/* Contenedor con tooltip compartido */
function lienzo(cont, alto) {
  cont.innerHTML = '';
  cont.classList.add('graf');
  const ancho = Math.max(280, Math.round(cont.clientWidth || 340));
  const svg = el('svg', { viewBox: `0 0 ${ancho} ${alto}`, width: '100%', height: alto, role: 'img' }, cont);
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  cont.appendChild(tip);
  const mostrar = (html, x, y) => {
    tip.innerHTML = html;
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.min(Math.max(4, x - w / 2), ancho - w - 4)}px`;
    tip.style.top = `${Math.max(0, y - h - 10)}px`;
  };
  const ocultar = () => { tip.hidden = true; };
  cont.addEventListener('pointerleave', ocultar);
  return { svg, ancho, alto, mostrar, ocultar };
}

/* Rejilla horizontal + etiquetas del eje Y */
function ejeY(svg, ticks, y, x0, x1, fmt) {
  const g = el('g', { class: 'eje' }, svg);
  for (const t of ticks) {
    el('line', { x1: x0, x2: x1, y1: y(t), y2: y(t), class: 'rejilla' }, g);
    const tx = el('text', { x: x0 - 6, y: y(t) + 4, 'text-anchor': 'end' }, g);
    tx.textContent = fmt(t);
  }
}

/* Barras apiladas. datos: [{etiqueta, valores:{serie:n}, nota?}], series: [{clave, nombre, color}] */
export function barrasApiladas(cont, { datos, series, fmtValor, fmtEje, alto = 210 }) {
  const { svg, ancho, mostrar, ocultar } = lienzo(cont, alto);
  const m = { t: 10, r: 6, b: 38, l: 34 };
  const total = d => series.reduce((s, x) => s + (d.valores[x.clave] || 0), 0);
  const maxV = Math.max(1, ...datos.map(total));
  const ticks = marcas(0, maxV, 4);
  const y = escala(0, ticks[ticks.length - 1], alto - m.b, m.t);
  ejeY(svg, ticks, y, m.l, ancho - m.r, fmtEje);

  const banda = (ancho - m.l - m.r) / datos.length;
  const bw = Math.min(26, banda * 0.56);
  datos.forEach((d, i) => {
    const cx = m.l + banda * i + banda / 2;
    let base = y(0);
    const col = el('g', { class: 'columna', style: `--i:${i}` }, svg);   // crece entera al entrar
    const tot = total(d);
    const segs = series.filter(s => (d.valores[s.clave] || 0) > 0);
    segs.forEach((s, j) => {
      const h = y(0) - y(d.valores[s.clave]);
      const top = base - h;
      const ultimo = j === segs.length - 1;
      const gap = j > 0 ? 2 : 0;            // 2px de superficie entre segmentos
      const hh = Math.max(0, h - gap);
      if (ultimo && hh > 4) {
        // solo el extremo de datos va redondeado (4px); la base, recta
        const r = 4, x0 = cx - bw / 2, x1 = cx + bw / 2, yb = base - gap, yt = top;
        el('path', { d: `M${x0},${yb} V${yt + r} Q${x0},${yt} ${x0 + r},${yt} H${x1 - r} Q${x1},${yt} ${x1},${yt + r} V${yb} Z`, fill: s.color }, col);
      } else {
        el('rect', { x: cx - bw / 2, y: top, width: bw, height: hh, fill: s.color }, col);
      }
      base = top;
    });
    const lbl = el('text', { x: cx, y: alto - 20, 'text-anchor': 'middle', class: 'ejex' + (d.actual ? ' fuerte' : '') }, svg);
    // "14 dic" en dos líneas: así no se pisan en el móvil
    d.etiqueta.split(' ').forEach((t, k) => { el('tspan', { x: cx, dy: k * 15 }, lbl).textContent = t; });
    // zona táctil: la columna entera, más grande que la barra
    const hit = el('rect', { x: m.l + banda * i, y: m.t, width: banda, height: alto - m.t - m.b, fill: 'transparent', class: 'hit' }, svg);
    const html = `<b>${esc(d.titulo || d.etiqueta)}</b>` +
      series.map(s => (d.valores[s.clave] ? `<span><i style="background:${s.color}"></i>${esc(s.nombre)} ${fmtValor(d.valores[s.clave])}</span>` : '')).join('') +
      `<span class="tot">Total ${fmtValor(tot)}</span>`;
    const ver = () => mostrar(html, cx, y(tot));
    hit.addEventListener('pointerenter', ver);
    hit.addEventListener('pointerdown', ver);
  });
  svg.addEventListener('pointerleave', ocultar);
}

/* Líneas sobre un eje temporal (días). series: [{nombre, color, guiones?, puntos:[{x(día), y}]}]
   invertir: valores menores arriba (ritmos, tiempos). banda: {y0, y1, etiqueta} */
export function lineas(cont, { series, fmtY, fmtX, fmtTip, alto = 200, invertir = false, banda, marcadores = false, dominioY, tiempo = false }) {
  const { svg, ancho, mostrar, ocultar } = lienzo(cont, alto);
  const m = { t: 12, r: 12, b: 26, l: 40 };
  const todos = series.flatMap(s => s.puntos);
  if (!todos.length) return;
  let xs = todos.map(p => p.x), ys = todos.map(p => p.y);
  if (banda) ys = ys.concat([banda.y0, banda.y1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (x0 === x1) { x0 -= 3; x1 += 3; }
  let [ymin, ymax] = dominioY || [Math.min(...ys), Math.max(...ys)];
  const pad = (ymax - ymin) * 0.12 || Math.abs(ymax) * 0.05 || 1;
  ymin -= pad; ymax += pad;
  const ticks = tiempo ? marcasTiempo(ymin, ymax, 4) : marcas(ymin, ymax, 4).filter(t => t >= ymin && t <= ymax);
  const x = escala(x0, x1, m.l + 4, ancho - m.r);
  const y = invertir ? escala(ymin, ymax, m.t, alto - m.b) : escala(ymin, ymax, alto - m.b, m.t);

  if (banda) {
    const ya = y(banda.y0), yb = y(banda.y1);
    el('rect', { x: m.l, y: Math.min(ya, yb), width: ancho - m.l - m.r, height: Math.abs(yb - ya), class: 'banda' }, svg);
    const t = el('text', { x: ancho - m.r - 4, y: Math.min(ya, yb) - 4, 'text-anchor': 'end', class: 'banda-lbl' }, svg);
    t.textContent = banda.etiqueta;
  }
  ejeY(svg, ticks, y, m.l, ancho - m.r, fmtY);
  // eje X: primera y última fecha
  for (const [v, anc] of [[x0, 'start'], [x1, 'end']]) {
    const t = el('text', { x: x(v), y: alto - 8, 'text-anchor': anc, class: 'ejex' }, svg);
    t.textContent = fmtX(v);
  }

  for (const s of series) {
    const pts = s.puntos.slice().sort((a, b) => a.x - b.x);
    if (pts.length > 1 && !s.sinLinea) {
      el('path', {
        d: pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join(' '),
        fill: 'none', stroke: s.color, 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
        'stroke-dasharray': s.guiones ? '5 4' : null,
        class: s.guiones ? 'traza guiones' : 'traza', pathLength: s.guiones ? null : 1
      }, svg);
    }
    if ((marcadores && !s.sinMarcas) || pts.length === 1) {
      for (const p of pts) el('circle', { cx: x(p.x), cy: y(p.y), r: s.sinLinea ? 3 : 4, fill: s.color, 'fill-opacity': s.sinLinea ? 0.6 : 1, class: 'marcador' }, svg);
    }
  }

  // Cruceta + tooltip: el punto más cercano en X
  const cruz = el('line', { y1: m.t, y2: alto - m.b, class: 'cruz', visibility: 'hidden' }, svg);
  const xsUnicos = [...new Set(todos.map(p => p.x))].sort((a, b) => a - b);
  const mover = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = (ev.clientX - r.left) * (ancho / r.width);
    let mejor = xsUnicos[0];
    for (const v of xsUnicos) if (Math.abs(x(v) - px) < Math.abs(x(mejor) - px)) mejor = v;
    cruz.setAttribute('x1', x(mejor)); cruz.setAttribute('x2', x(mejor));
    cruz.setAttribute('visibility', 'visible');
    const filas = series.map(s => ({ s, p: s.puntos.find(p => p.x === mejor) })).filter(f => f.p);
    const yTop = Math.min(...filas.map(f => y(f.p.y)));
    mostrar(fmtTip(mejor, filas), x(mejor), yTop);
  };
  svg.addEventListener('pointermove', mover);
  svg.addEventListener('pointerdown', mover);
  svg.addEventListener('pointerleave', () => { cruz.setAttribute('visibility', 'hidden'); ocultar(); });
}
