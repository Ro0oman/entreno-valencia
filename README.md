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

## Diseño

Oscuro, un color por deporte (`--carrera`, `--boxeo`… en `styles.css`) y tres pestañas:

- **Hoy**: cuenta atrás (al tocarla, va a Carreras), la semana en una tira y el día elegido.
  El bloque grande es lo siguiente por hacer: primero fisio, luego la sesión y al final lo opcional.
- **Calendario** (`#calendario`): el mes, relleno lo hecho y con borde lo previsto, y las carreras (`#carreras`).
- **Datos** (`#datos`): Semana, Correr, Fuerza y Año. Cada tarjeta empieza por la conclusión y luego la gráfica.

Desde 960 px, Hoy (con mañana entero), Calendario y Carreras se ven a la vez, y Datos enseña todas las tarjetas en columnas. No repetir el mismo dato en dos sitios.

**Movimiento:** solo responde a lo que haces, nunca al refresco automático. Los cambios de pestaña, día, mes y
los checks pasan por `transicion(tipo, fn)` (`app.js`), que usa View Transitions; el CSS va todo junto en el bloque
MOVIMIENTO de `styles.css`, dentro de `prefers-reduced-motion:no-preference`.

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
    // "nombreCorto": "10K Valencia" → el que sale en la cuenta atrás de la pestaña Hoy
    // "sinCuenta": true → sale en la lista y el calendario, pero no en la cuenta atrás de arriba
    // "enlaces": [{ "texto": "Web oficial", "url": "https://…" }] → botones bajo la carrera (solo https)
    // "coords": [39.474, -0.364] → previsión del tiempo (Open-Meteo) a la hora de salida, desde 7 días antes
  ],

  "marcas": [                      // mejores marcas, tiempo oficial en segundos
    { "prueba": "10K", "tiempo_s": 3079, "fecha": "2026-04-12" },
    { "prueba": "Media maratón", "tiempo_s": 7310, "fecha": "2026-02-15", "nombre": "Media de Torrent" }
    // Si en una carrera del plan ya corrida (10K o media) el reloj da un tiempo mejor,
    // la web la enseña como NUEVA con el tiempo del reloj hasta que se apunte el oficial aquí.
  ],

  "cerrado": {                     // días con el gimnasio de boxeo cerrado (opcional)
    "titulo": "Gimnasio cerrado", "texto": "Hoy no hay boxeo.",
    "dias": ["2026-12-24", "2026-12-25"]
  },                               // → aviso en el día y lista bajo el mes

  "rutinas": {                     // sesiones que se repiten, escritas una sola vez
    "isometricos": { "tipo": "fisio", "titulo": "Isométricos · talón", "resumen": "…", "detalle": "…", "bloques": [] }
  },                               // un día las usa con { "rutina": "isometricos" } (+ campos que cambien ese día)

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
| `tipo` | `carrera` · `boxeo` · `fuerza` · `bici` · `fisio` · `flexible` · `descanso` · `objetivo` · `otro` (`fisio` y `otro` nunca salen como "Sin registro") |
| `titulo` | Lo que se lee en grande |
| `detalle` | Instrucciones |
| `resumen` | Una línea visible; `detalle` y `bloques` quedan plegados en "Cómo se hace" |
| `rutina` | Id de `plan.rutinas`: la sesión parte de esa y se le aplican los demás campos |
| `calendario` | `false` → solo en la ficha del día, no en las casillas de semana y mes (lo diario) |
| `hora` | `"18:00"` |
| `pulso` | `"145-162"` (se pinta en ppm) |
| `corto` | Abreviatura en el calendario para `objetivo` (`"10K"`) |
| `provisional` | `true` → se pinta con borde discontinuo y no sale "Sin registro" si no hay actividad |
| `opcional` | Con `provisional`, la etiqueta dice "Opcional" en vez de "Provisional" (p. ej. la sombra) |
| `estado` | `"hecho"` · `"saltado"` |
| `parado` | `true` → la empezaste y la cortaste: deja de salir como pendiente y enseña el `registro` del día al lado |
| `dato` | Lo que salió (`"26,4 km · 1h11 · 169 ppm"`) |
| `bloques` | Listas de ejercicios: `[{ "titulo": "Movilidad · 10 min", "items": [["Gato-vaca", "10"], "Postura del niño"] }]` |
| `ritmo_obj` | Franja de ritmo de las series en s/km (`[305, 315]` = 5:05–5:15). La pestaña Datos compara cada serie con ella |

Antes de hacer push: `node -e "JSON.parse(require('fs').readFileSync('public/plan.json'))"`.

---

## Sombra (`public/sombra.json` → `sombra.html`)

Temporizador de sombra a pantalla completa: cuenta atrás en grande, la combinación que
toca (número + nombre de cada golpe + qué hacer después), campana al empezar y acabar
cada asalto, aviso a 10 s del final, pitidos 3-2-1, la combinación dicha en voz alta y
la pantalla fija (Wake Lock) mientras corre. Se abre con `sombra.html?s=<id>` o con el
botón **▶ Empezar sombra** de cualquier sesión de `plan.json` que tenga `"sombra": "<id>"`.

Igual que el plan, lo edita Claude desde el chat y la web coge la copia más reciente
(servidor o GitHub) según `actualizado`.

```jsonc
{
  "actualizado": "2026-12-19T21:30:00+01:00",
  "porDefecto": "tecnica-3",
  "golpes": { "1": "Recto izq.", "2": "Recto der.", "3": "Crochet izq." },
  "sesiones": {
    "tecnica-3": {
      "titulo": "Sombra · 3 asaltos",
      "detalle": "Texto antes de empezar",
      "foco": "La corrección de la semana (sale siempre abajo)",
      "preparacion": 10,                       // s antes del 1er asalto
      "asaltos": [
        { "dur": 180, "descanso": 60,           // s; el último asalto no lleva descanso
          "ritmo": "1ª mitad al 50 %", "peso": "1 kg",   // opcionales
          "cambio": 30,                         // con varias combos: cambia cada 30 s
          "combos": [ { "c": "1-1-2", "tras": "Paso atrás", "nota": "…" } ] }
      ]
    }
  }
}
```

En `c`, los números son golpes (`golpes`) y se pueden mezclar palabras: `esquiva`, `pies`.

**Qué corregir:** el bloque opcional `correcciones` (`fecha`, `primero`, `puntos`, `bien`, `antes`)
guarda las críticas del último vídeo. Se abren con el botón **Qué corregir** del temporizador,
que se oculta mientras corre el tiempo. Con cada vídeo nuevo se sustituye entero.

---

## Fisio (`public/fisio.json`) y checks

El mismo temporizador con `sombra.html?p=fisio&s=<id>`. Una rutina de `plan.json` lo abre con
`"timer": "<id>"`. Cada asalto lleva `etq` y `combos: [{ "txt": "Derecha" }]`, o bien
`reps` + `tempo: [["Sube", 3], ["Baja", 3]]` para guiar repeticiones lentas.
Un `descanso` de 10 s o menos se anuncia como cambio de pierna.

**Checks:** toda sesión con `rutina` se puede marcar como hecha (hoy o días pasados), en el
calendario o al acabar el temporizador. Pide `APP_PIN`; "Recordar en este móvil" guarda un pase
de 180 días que solo sirve para esto. Se guardan en `DATA_DIR/hechos.json` (por defecto `/app/data`).

**En Coolify hace falta un volumen persistente con destino `/app/data`**, o los checks se
borran en cada despliegue. `GET /api/hechos` los devuelve.

## Datos personales (con PIN)

El botón **Ver datos personales** (en Carreras) pide un PIN y muestra lo privado:
justificantes, códigos de inscripción… Nada de eso está en el repo, que es público.
Vive en dos variables de entorno de Coolify:

| Variable | Qué es |
|---|---|
| `APP_PIN` | El PIN |
| `DATOS_PRIVADOS` | JSON en una línea, por fecha de carrera |

```json
{"carreras":{"2026-12-27":{"enlaces":[{"texto":"Mi justificante","url":"https://…"}]},"2027-01-10":{"nota":"Código de inscripción: …"}}}
```

Los `enlaces` se añaden a los de la carrera y la `nota` sale debajo. Tras cambiar
una variable hay que redesplegar. Límite: 5 fallos por IP cada 15 min y 30 en
total por hora. Si falta alguna variable, el botón avisa de que no está configurado.

---

## Datos (`public/datos.json`)

Lo entrenado de verdad, para la pestaña **Datos** y para marcar ✓ en el calendario.
**No se edita a mano**: lo escribe `scripts/importar.mjs` a partir de lo que devuelven
los conectores de COROS y Hevy.

```bash
node scripts/importar.mjs coros  salida.txt   # querySportRecords
node scripts/importar.mjs carga  salida.txt   # queryTrainingLoadAssessment
node scripts/importar.mjs forma  salida.txt   # queryFitnessAssessmentOverview
node scripts/importar.mjs hevy   salida.json  # get_user_workouts (guarda también el mejor set de cada ejercicio)
node scripts/importar.mjs series vueltas.json # queryActivityLapData de un día de series (importa antes "coros")
node scripts/importar.mjs ignorar 482355565423526089   # quita una actividad y no la reimporta
```

Fusiona sin duplicar (por id o fecha), así que repetir una importación no rompe nada.

**Sesiones duplicadas en COROS** (p. ej. el rodillo grabado con el reloj *y* el `.fit` de
MyWhoosh importado a la vez): se quitan con `ignorar <labelId>`. El id queda en
`datos.json → ignorar` y las importaciones siguientes lo saltan aunque siga en COROS.
Una tarea programada de Claude lo hace sola **cada 3 días** y hace push.

Qué guarda y qué no:

| Sí | No |
|---|---|
| Actividades: fecha, tipo, duración, distancia, ritmo, FC media, series | Coordenadas |
| Carga corta/larga y relación (COROS) | Sueño, HRV, pulso en reposo |
| Predicciones 5K/10K/media y VO2max (una por importación) | Nombres automáticos con el pueblo ("Alacuás Ciclismo") |
| Hevy: por ejercicio, series y mejor set (kg × reps) | |
| Series: ritmo, distancia y FC media de cada serie | |

**Pestaña Datos**, de arriba abajo: esta semana · horas por semana · km corriendo por
semana (aviso ▲ si subes más de un 30 % y 5 km de golpe) · carga · camino al 10K
(predicción, ritmo a pulso fácil, series contra el objetivo) · fuerza de pierna y
semanas con ejercicios del fisio · mejores marcas · tu año (totales y mapa de constancia).
Cada bloque explica debajo qué es y cómo se lee.

**Cómo se cruza con el plan:** una sesión planificada queda hecha si ese día hay
una actividad del mismo tipo (`carrera`, `bici`, `boxeo`, `fuerza`; el día `flexible`
vale con bici, fuerza o carrera). Lo que no encaja sale como "Además". "Sin registro"
solo aparece en días que la última importación ya cubría. La fuerza de Hevy se funde
con la sesión del reloj que coincide en hora.

---

## Estructura

```
server.js            Express: estáticos + cabeceras + /salud
public/plan.json     ← EL PLAN (lo edita Claude desde el chat)
public/sombra.json   ← sesiones de sombra (temporizador sombra.html + sombra.js)
public/datos.json    ← LO HECHO (lo escribe scripts/importar.mjs)
public/app.js        Calendario + pestaña Datos (sin dependencias)
public/graficos.js   Gráficos SVG a mano
public/index.html
public/styles.css
scripts/importar.mjs Importador de COROS y Hevy
Dockerfile
```

---

## Coolify

Mismo despliegue que antes: **Build Pack** `Dockerfile`, **puerto** `3000`, dominio
`https://entreno.romandev.app`. Variables: `APP_PIN` y `DATOS_PRIVADOS` (ver arriba).
`SESSION_SECRET` y el volumen `/app/data` ya no se usan (se pueden dejar; no molestan).

Para que cada push redespliegue solo: en la app de Coolify, **Advanced → Auto Deploy**
activado, con el webhook de GitHub o la GitHub App de Coolify conectada al repo.

Comprobación: `curl https://entreno.romandev.app/salud` → `{"ok":true}`

## Local

```bash
npm install
npm run dev      # → http://localhost:3000
```
