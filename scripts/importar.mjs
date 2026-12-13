#!/usr/bin/env node
/* Importa datos de los conectores (COROS y Hevy) a public/datos.json.

   Uso:
     node scripts/importar.mjs coros  <archivo>   salida de querySportRecords
     node scripts/importar.mjs carga  <archivo>   salida de queryTrainingLoadAssessment
     node scripts/importar.mjs forma  <archivo>   salida de queryFitnessAssessmentOverview
     node scripts/importar.mjs hevy   <archivo>   salida de get_user_workouts (JSON)
     node scripts/importar.mjs ignorar <labelId>  quita una actividad de COROS y no la vuelve a importar
                                                  (p. ej. el duplicado de un .fit de MyWhoosh)

   Fusiona sin duplicar (por id o por fecha) y es idempotente: importar dos veces
   lo mismo deja el fichero igual. Las cuentas (duraciones, ritmos) las hace este
   script, no quien lo llama.

   Privacidad: no guarda coordenadas, ni sueño, ni HRV, ni pulso en reposo. Los
   nombres automáticos de COROS ("Alacuás Ciclismo") se descartan porque solo
   dicen el pueblo. */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATOS = path.join(RAIZ, 'public', 'datos.json');
const TZ = 'Europe/Madrid';

/* ---------- utilidades ---------- */
const leerTexto = (f) => {
  let t = fs.readFileSync(f, 'utf8').trim();
  // La salida del conector a veces llega como string JSON ("...\n...")
  if (t.startsWith('"')) { try { t = JSON.parse(t); } catch { /* se queda como está */ } }
  // o envuelta como [{type:'text', text:'...'}]
  if (t.startsWith('[')) { try { const a = JSON.parse(t); if (a[0]?.text) t = a.map(x => x.text).join('\n'); } catch { /* idem */ } }
  return t;
};
const aSeg = (hms) => hms.split(':').map(Number).reduce((a, n) => a * 60 + n, 0); // "1:17:22" | "57:42"
const hoyMadrid = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const fechaMadrid = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
const ahoraISO = () => {
  // ISO con el desfase real de Madrid (+01:00 en invierno, +02:00 en verano)
  const d = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(d).map(x => [x.type, x.value]));
  const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const off = Math.round((local - d.getTime()) / 60000);
  const s = off >= 0 ? '+' : '-';
  const hh = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0');
  const mm = String(Math.abs(off) % 60).padStart(2, '0');
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${s}${hh}:${mm}`;
};

const cargarDatos = () => {
  try { return JSON.parse(fs.readFileSync(DATOS, 'utf8')); }
  catch { return { actualizado: null, actividades: [], hevy: [], carga: [], forma: [], ignorar: [] }; }
};
const guardar = (d) => {
  d.actualizado = ahoraISO();
  const fuera = new Set(d.ignorar);
  d.actividades = d.actividades.filter(a => !fuera.has(a.id));
  d.actividades.sort((a, b) => b.inicio - a.inicio);
  d.hevy.sort((a, b) => b.inicio - a.inicio);
  d.carga.sort((a, b) => b.fecha.localeCompare(a.fecha));
  d.forma.sort((a, b) => b.fecha.localeCompare(a.fecha));
  const tmp = DATOS + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 1) + '\n');
  fs.renameSync(tmp, DATOS);
};

/* ---------- COROS: tipo de deporte → tipo del plan ---------- */
const tipoDe = (code) => {
  if (code >= 100 && code <= 103) return 'carrera';
  if ((code >= 200 && code <= 205) || code === 299) return 'bici';
  if (code === 906) return 'boxeo';
  if (code === 400 || code === 402 || code === 9901) return 'fuerza'; // "Gym Cardio" es como graba el reloj la fuerza
  if (code === 900) return 'paseo';
  return 'otro';
};
const NOMBRE_AUTO = /\s(Ciclismo|Carrera|Caminata|Senderismo|Natación)$/;

function importarCoros(texto) {
  const bloques = texto.split(/\n(?=\s*\d+\.\s.+?\s—\s\d{4}-\d{2}-\d{2}\s*$)/m);
  const out = [];
  for (const b of bloques) {
    const cab = b.match(/^\s*\d+\.\s(.+?)\s—\s(\d{4}-\d{2}-\d{2})\s*$/m);
    const id = b.match(/LabelId:\s*(\d+)\s*\|\s*SportType:\s*(\d+)/);
    if (!cab || !id) continue;
    const g = (re) => b.match(re)?.[1];
    const deporte = Number(id[2]);
    const lugar = g(/Location:\s*(.+)/)?.trim();
    const dist = b.match(/Distance:\s*([\d.]+)\s*(km|m)\b/);
    const ritmo = g(/Average Pace:\s*(\d+:\d{2})\s*\/km/);
    const a = {
      id: id[1],
      fecha: cab[2],
      inicio: Number(g(/startTimestamp=(\d+)/)) || null,
      fin: Number(g(/endTimestamp=(\d+)/)) || null,
      deporte,
      tipo: tipoDe(deporte),
      nombre: lugar && !NOMBRE_AUTO.test(lugar) ? lugar : null,
      duracion_s: g(/Duration:\s*([\d:]+)/) ? aSeg(g(/Duration:\s*([\d:]+)/)) : null,
      distancia_km: dist ? +(dist[2] === 'm' ? dist[1] / 1000 : +dist[1]).toFixed(2) : null,
      ritmo_s_km: ritmo ? aSeg(ritmo) : null,
      velocidad_kmh: g(/Average Speed:\s*([\d.]+)\s*km\/h/) ? Number(g(/Average Speed:\s*([\d.]+)/)) : null,
      fc_media: g(/Avg HR:\s*(\d+)/) ? Number(g(/Avg HR:\s*(\d+)/)) : null,
      series: g(/Sets:\s*(\d+)/) ? Number(g(/Sets:\s*(\d+)/)) : null
    };
    for (const k of Object.keys(a)) if (a[k] === null) delete a[k];
    out.push(a);
  }
  return out;
}

function importarCarga(texto) {
  const out = [];
  const re = /(\d{4}-\d{2}-\d{2})\s*\n\s*Comment:\s*(.+?)\s*\n\s*Short-Term Load:\s*([\d.]+)\s*\n\s*Long-Term Load:\s*([\d.]+)\s*\n\s*Load Ratio:\s*([\d.]+)/g;
  for (const m of texto.matchAll(re)) {
    out.push({ fecha: m[1], estado: m[2], corta: Number(m[3]), larga: Number(m[4]), ratio: Number(m[5]) });
  }
  return out;
}

function importarForma(texto) {
  const g = (re) => texto.match(re)?.[1];
  const f = {
    fecha: hoyMadrid(),
    vo2max: g(/VO2max:\s*([\d.]+)/) ? Number(g(/VO2max:\s*([\d.]+)/)) : null,
    umbral_s_km: g(/Threshold Pace:\s*(\d+:\d{2})/) ? aSeg(g(/Threshold Pace:\s*(\d+:\d{2})/)) : null,
    p5k_s: g(/5 km Prediction:\s*([\d:]+)/) ? aSeg(g(/5 km Prediction:\s*([\d:]+)/)) : null,
    p10k_s: g(/10 km Prediction:\s*([\d:]+)/) ? aSeg(g(/10 km Prediction:\s*([\d:]+)/)) : null,
    pmedia_s: g(/Half Marathon Prediction:\s*([\d:]+)/) ? aSeg(g(/Half Marathon Prediction:\s*([\d:]+)/)) : null
  };
  if (!f.p10k_s && !f.vo2max) return [];
  for (const k of Object.keys(f)) if (f[k] === null) delete f[k];
  return [f];
}

function importarHevy(texto) {
  let j = JSON.parse(texto);
  const ws = Array.isArray(j) ? j : (j.workouts || []);
  return ws.map(w => {
    const series = (w.exercises || []).reduce((n, e) => n + (e.sets || []).filter(s => s.type !== 'warmup').length, 0);
    const volumen = (w.exercises || []).reduce((t, e) => t + (e.sets || []).reduce((u, s) =>
      u + (s.type !== 'warmup' && s.weight_kg && s.reps ? s.weight_kg * s.reps : 0), 0), 0);
    return {
      id: w.id,
      fecha: fechaMadrid(w.start_time),
      inicio: Math.round(Date.parse(w.start_time) / 1000),
      fin: Math.round(Date.parse(w.end_time) / 1000),
      titulo: w.title,
      ejercicios: (w.exercises || []).length,
      series,
      volumen_kg: Math.round(volumen)
    };
  });
}

/* ---------- fusión ---------- */
function fusionar(lista, nuevos, clave) {
  const idx = new Map(lista.map((x, i) => [x[clave], i]));
  let alta = 0, cambio = 0;
  for (const n of nuevos) {
    if (idx.has(n[clave])) {
      const i = idx.get(n[clave]);
      if (JSON.stringify(lista[i]) !== JSON.stringify(n)) { lista[i] = n; cambio++; }
    } else { idx.set(n[clave], lista.length); lista.push(n); alta++; }
  }
  return { alta, cambio };
}

const [, , modo, archivo] = process.argv;
if (!modo || !archivo) {
  console.error('Uso: node scripts/importar.mjs <coros|carga|forma|hevy> <archivo>  |  ignorar <labelId>');
  process.exit(1);
}
const d = cargarDatos();
for (const k of ['actividades', 'hevy', 'carga', 'forma', 'ignorar']) d[k] ||= [];

if (modo === 'ignorar') {
  const id = String(archivo).trim();
  if (!/^\d+$/.test(id)) { console.error(`"${id}" no parece un LabelId de COROS.`); process.exit(1); }
  const estaba = d.actividades.some(a => a.id === id);
  if (!d.ignorar.includes(id)) d.ignorar.push(id);
  guardar(d);
  console.log(`ignorar: ${id} ${estaba ? 'quitada de' : 'no estaba en'} actividades; no se volverá a importar.`);
  process.exit(0);
}

const texto = leerTexto(archivo);
let nuevos, r;
if (modo === 'coros') {
  nuevos = importarCoros(texto);
  r = fusionar(d.actividades, nuevos.filter(a => !d.ignorar.includes(a.id)), 'id');
}
else if (modo === 'carga') { nuevos = importarCarga(texto); r = fusionar(d.carga, nuevos, 'fecha'); }
else if (modo === 'forma') { nuevos = importarForma(texto); r = fusionar(d.forma, nuevos, 'fecha'); }
else if (modo === 'hevy') { nuevos = importarHevy(texto); r = fusionar(d.hevy, nuevos, 'id'); }
else { console.error(`Modo desconocido: ${modo}`); process.exit(1); }

if (!nuevos.length) { console.error(`No he encontrado nada que importar en ${archivo} (modo ${modo}).`); process.exit(2); }
guardar(d);
console.log(`${modo}: ${nuevos.length} leídos · ${r.alta} nuevos · ${r.cambio} actualizados → public/datos.json`);
