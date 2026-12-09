import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const app = express();
app.set('trust proxy', 1); // detrás del proxy de Coolify
app.disable('x-powered-by');

/* Cabeceras de seguridad. Todo del mismo origen salvo:
   - GA4 (googletagmanager / google-analytics)
   - raw.githubusercontent.com: la web lee plan.json también desde GitHub, así
     un push se ve en unos minutos aunque Coolify no haya redesplegado. */
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; " +
    "connect-src 'self' https://raw.githubusercontent.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; " +
    "style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.google-analytics.com https://*.googletagmanager.com; " +
    "font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
});

app.get('/salud', (_req, res) => res.json({ ok: true }));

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
