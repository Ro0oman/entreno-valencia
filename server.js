import express from 'express';
import crypto from 'node:crypto';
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

app.post('/api/privado', express.json({ limit: '1kb' }), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const pin = process.env.APP_PIN;
  let datos = null;
  try { datos = JSON.parse(process.env.DATOS_PRIVADOS || ''); } catch { /* sin datos */ }
  if (!pin || !datos) return res.status(503).json({ error: 'sin-configurar' });

  const ahora = Date.now();
  if (ahora - fallosTotal.desde > 60 * 60e3) fallosTotal = { n: 0, desde: ahora };
  for (const [ip, r] of fallosIp) if (ahora > r.hasta) fallosIp.delete(ip);
  const reg = fallosIp.get(req.ip);
  if ((reg && reg.n >= 5) || fallosTotal.n >= 30) return res.status(429).json({ error: 'espera' });

  const ok = crypto.timingSafeEqual(huella(req.body?.pin ?? ''), huella(pin));
  if (!ok) {
    const r = reg || { n: 0, hasta: ahora + 15 * 60e3 };
    r.n++; fallosIp.set(req.ip, r); fallosTotal.n++;
    return res.status(401).json({ error: 'pin' });
  }
  fallosIp.delete(req.ip);
  res.json(datos);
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
