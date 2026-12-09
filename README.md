# entreno-valencia

Calendario de entrenamiento de Roman: qué toca **hoy**, **mañana**, la semana y el mes,
y la cuenta atrás a las carreras. Vive en **https://entreno.romandev.app**.

Sin base de datos y sin login. Todo el plan es un archivo: **`public/plan.json`**.

---

## Cómo se actualiza

1. Roman le dice a Claude en el chat cómo está o qué cambia ("hoy no puedo ir a boxeo",
   "me duele el gemelo", "muévelo al jueves").
2. Claude edita `public/plan.json`, cambia `actualizado` y hace commit + push a `main`.
3. La web lo ve sola:
   - lee `plan.json` del propio servidor **y** de `raw.githubusercontent.com` a la vez,
     y se queda con el que tenga el `actualizado` más reciente;
   - así, aunque Coolify tarde en redesplegar (o no tenga el auto-deploy activado),
     el cambio aparece en unos 5 minutos, que es lo que cachea GitHub;
   - al volver a abrir la pestaña recarga el plan y recalcula qué día es.

---

## `plan.json`

```jsonc
{
  "actualizado": "2026-12-09T12:30:00+01:00", // súbelo en cada cambio: decide qué copia gana
  "aviso": "Texto corto arriba del todo (opcional)",
  "inicio": "2026-12-09",          // desde aquí se aplica la semana tipo
  "fin": "2027-06-30",             // opcional

  "objetivos": [                   // carreras: cuenta atrás y lista
    { "fecha": "2027-01-10", "hora": "09:30", "nombre": "10K Valencia…", "corto": "10K",
      "lugar": "…", "meta": "52-53 min", "estado": "confirmada" }
  ],

  "semanaTipo": {                  // lunes, martes, miercoles, jueves, viernes, sabado, domingo
    "miercoles": [ { "tipo": "boxeo", "titulo": "Boxeo", "hora": "18:00", "detalle": "…" } ]
  },

  "dias": {                        // lo que cambia un día concreto
    "2026-12-13": {
      "sesiones": [ { "tipo": "carrera", "titulo": "Tirada 6 km", "pulso": "145-162" } ],
      "nota": "Nota del entrenador para ese día",
      "registro": "Lo que Roman contó ese día (cansado, molestias…)"
    }
  }
}
```

**Precedencia de un día:** si `dias[fecha]` trae `sesiones`, mandan esas (aunque sea `[]`,
que deja el día vacío). Si no, se usa la semana tipo. `nota` y `registro` se muestran siempre.

**Campos de una sesión:**

| Campo | Para qué |
|---|---|
| `tipo` | `carrera` · `boxeo` · `fuerza` · `bici` · `flexible` · `descanso` · `objetivo` · `otro` |
| `titulo` | Lo que se lee en grande |
| `detalle` | Instrucciones |
| `hora` | `"18:00"` |
| `pulso` | `"145-162"` (se pinta en ppm) |
| `corto` | Abreviatura en el calendario para `objetivo` (`"10K"`) |
| `provisional` | `true` → se pinta con borde discontinuo |
| `estado` | `"hecho"` · `"saltado"` |
| `dato` | Lo que salió (`"26,4 km · 1h11 · 169 ppm"`) |

Antes de hacer push: `node -e "JSON.parse(require('fs').readFileSync('public/plan.json'))"`.

---

## Estructura

```
server.js          Express: estáticos + cabeceras + /salud
public/plan.json   ← EL PLAN
public/app.js      Calendario (sin dependencias)
public/index.html
public/styles.css
Dockerfile
```

---

## Coolify

Mismo despliegue que antes: **Build Pack** `Dockerfile`, **puerto** `3000`, dominio
`https://entreno.romandev.app`. Ya no hacen falta `APP_PIN`, `SESSION_SECRET` ni el
volumen `/app/data` (se pueden dejar; no molestan).

Para que cada push redespliegue solo: en la app de Coolify, **Advanced → Auto Deploy**
activado, con el webhook de GitHub o la GitHub App de Coolify conectada al repo.

Comprobación: `curl https://entreno.romandev.app/salud` → `{"ok":true}`

## Local

```bash
npm install
npm run dev      # → http://localhost:3000
```
