import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const app = express();
app.set('trust proxy', 1); // detrás del proxy de Coolify
app.disable('x-powered-by');

/* Cabeceras de seguridad. Todo del mismo origen salvo:
   - GA4 (googletagmanager / google-analytics)
   - api.open-meteo.com: previsión del tiempo la semana de cada carrera
   - raw.githubusercontent.com: la web lee plan.json también desde GitHub, así
     un push se ve en unos minutos aunque Coolify no haya redesplegado. */
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; " +
    "connect-src 'self' https://raw.githubusercontent.com https://api.open-meteo.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; " +
    "style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.google-analytics.com https://*.googletagmanager.com; " +
    "font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
});

app.get('/salud', (_req, res) => res.json({ ok: true }));

/* Datos personales detrás de un PIN.
   El PIN (APP_PIN) y los datos (DATOS_PRIVADOS, un JSON) viven en las variables
   de entorno de Coolify, nunca en el repo: el repo y plan.json son públicos.
   Límite de intentos: 5 fallos por IP cada 15 min y 30 fallos en total por hora,
   para que un PIN de 4 cifras no se pueda sacar probando. */
const huella = s => crypto.createHash('sha256').update(String(s)).digest();
const fallosIp = new Map();           // ip -> { n, hasta }
let fallosTotal = { n: 0, desde: Date.now() };

/* Comprueba el PIN. Si falla, responde ella misma y devuelve false. */
function pinValido(req, res) {
  const pin = process.env.APP_PIN;
  const ahora = Date.now();
  if (ahora - fallosTotal.desde > 60 * 60e3) fallosTotal = { n: 0, desde: ahora };
  for (const [ip, r] of fallosIp) if (ahora > r.hasta) fallosIp.delete(ip);
  const reg = fallosIp.get(req.ip);
  if ((reg && reg.n >= 5) || fallosTotal.n >= 30) { res.status(429).json({ error: 'espera' }); return false; }

  const ok = crypto.timingSafeEqual(huella(req.body?.pin ?? ''), huella(pin));
  if (!ok) {
    const r = reg || { n: 0, hasta: ahora + 15 * 60e3 };
    r.n++; fallosIp.set(req.ip, r); fallosTotal.n++;
    res.status(401).json({ error: 'pin' });
    return false;
  }
  fallosIp.delete(req.ip);
  return true;
}

app.post('/api/privado', express.json({ limit: '1kb' }), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let datos = null;
  try { datos = JSON.parse(process.env.DATOS_PRIVADOS || ''); } catch { /* sin datos */ }
  if (!process.env.APP_PIN || !datos) return res.status(503).json({ error: 'sin-configurar' });
  if (pinValido(req, res)) res.json(datos);
});

/* Checks de fisio y sombra.
   Se guardan en DATA_DIR/hechos.json (por defecto /app/data). En Coolify esa
   carpeta tiene que ser un volumen persistente o se borra en cada despliegue.
   Leer es público, como el resto de la web; marcar pide el PIN o un pase.
   El pase sale de un PIN correcto, solo sirve para esto, caduca a los 180 días
   y en disco solo queda su huella. Cambiar APP_PIN los anula todos. */
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const F_HECHOS = path.join(DATA_DIR, 'hechos.json');
const DIAS_PASE = 180;
let hechos = { dias: {}, pases: [] };
try {
  const j = JSON.parse(fs.readFileSync(F_HECHOS, 'utf8'));
  hechos = { dias: j.dias || {}, pases: j.pases || [] };
} catch (e) {
  if (e.code !== 'ENOENT') {           // ilegible: se aparta, no se machaca
    console.error('hechos.json no se puede leer:', e.message);
    try { fs.renameSync(F_HECHOS, `${F_HECHOS}.roto-${Date.now()}`); } catch { /* nada */ }
  }
}
function guardarHechos(nuevo) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(`${F_HECHOS}.tmp`, JSON.stringify(nuevo, null, 1));
  fs.renameSync(`${F_HECHOS}.tmp`, F_HECHOS);   // atómico: nunca queda a medias
  hechos = nuevo;
}
const huellaPase = p => crypto.createHmac('sha256', String(process.env.APP_PIN)).update(p).digest('hex');
const fechaOk = f => typeof f === 'string' && /^20\d\d-\d\d-\d\d$/.test(f) && !Number.isNaN(Date.parse(f));
const hoyMadrid = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());

app.get('/api/hechos', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ dias: hechos.dias });
});

app.post('/api/hecho', express.json({ limit: '1kb' }), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.APP_PIN) return res.status(503).json({ error: 'sin-configurar' });
  const { fecha, id, hecho, pase, recordar } = req.body || {};
  if (!fechaOk(fecha) || fecha > hoyMadrid() || typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id) || typeof hecho !== 'boolean') {
    return res.status(400).json({ error: 'datos' });
  }
  const ahora = Date.now();
  let pases = hechos.pases.filter(p => p.hasta > ahora);
  let nuevoPase;
  if (typeof pase === 'string' && pase) {
    const h = huellaPase(pase);
    if (!pases.some(p => p.h === h)) return res.status(401).json({ error: 'pase' });
  } else {
    if (!pinValido(req, res)) return;
    if (recordar === true) {
      nuevoPase = crypto.randomBytes(32).toString('base64url');
      pases = [...pases, { h: huellaPase(nuevoPase), hasta: ahora + DIAS_PASE * 864e5 }].slice(-10);
    }
  }
  const delDia = new Map(Object.entries(hechos.dias[fecha] || {}));
  if (hecho) delDia.set(id, new Date().toISOString()); else delDia.delete(id);
  const dias = { ...hechos.dias, [fecha]: Object.fromEntries(delDia) };
  if (!delDia.size) delete dias[fecha];
  try { guardarHechos({ dias, pases }); } catch (e) {
    console.error('No se han podido guardar los checks:', e.message);
    return res.status(500).json({ error: 'guardar' });
  }
  res.json({ dias, pase: nuevoPase });
});

// Sin caché larga: revalida cada carga (ETag → 304 si no cambió).
// plan.json, además, con no-cache explícito: es lo que cambia en cada push.
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: 0,
  etag: true,
  setHeaders: (res, file) => {
    if (file.endsWith('.json')) res.setHeader('Cache-Control', 'no-cache');
  }
}));

app.listen(PORT, '0.0.0.0', () => console.log(`Escuchando en :${PORT}`));
