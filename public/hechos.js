/* Checks de fisio y sombra ("Marcar como hecho").
   Lo compartido entre el calendario (app.js) y el temporizador (sombra.js):
   leer los checks del servidor, marcarlos y pedir el PIN la primera vez.
   Con "Recordar en este móvil" se guarda un pase que solo sirve para marcar
   checks: el PIN no se guarda y los datos personales lo siguen pidiendo. */

const PASE = 'entreno-pase';
const leerPase = () => { try { return localStorage.getItem(PASE) || ''; } catch { return ''; } };
const ponerPase = v => { try { v ? localStorage.setItem(PASE, v) : localStorage.removeItem(PASE); } catch { /* sin almacenamiento */ } };

/* { 'YYYY-MM-DD': { idRutina: 'fecha y hora' } } */
export async function leerHechos() {
  const r = await fetch('/api/hechos', { cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()).dias || {};
}

const enviar = cuerpo => fetch('/api/hecho', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(cuerpo), cache: 'no-store'
});
const textoError = s => s === 401 ? 'PIN incorrecto.'
  : s === 429 ? 'Demasiados intentos. Prueba dentro de un rato.'
  : s === 503 ? 'Falta configurar el PIN en el servidor.'
  : 'No se ha podido guardar. Prueba otra vez.';

let dlg = null;
function crearDialogo() {
  dlg = document.createElement('dialog');
  dlg.className = 'dhecho';
  dlg.setAttribute('aria-labelledby', 'dhTit');
  dlg.innerHTML = `<form method="dialog">
    <h2 id="dhTit"></h2>
    <label for="dhPin">PIN</label>
    <input id="dhPin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" required>
    <label class="dh-rec"><input id="dhRec" type="checkbox" checked> Recordar en este móvil</label>
    <p class="dh-msg" role="alert"></p>
    <div class="dh-bot"><button type="button" class="dh-no">Cancelar</button><button type="submit" class="dh-si">Guardar</button></div>
  </form>`;
  document.body.append(dlg);
}
function pedirPin(cambio, aviso) {
  if (!dlg) crearDialogo();
  const q = s => dlg.querySelector(s);
  q('#dhTit').textContent = cambio.hecho ? 'Marcar como hecho' : 'Quitar el check';
  q('#dhPin').value = '';
  q('.dh-msg').textContent = aviso || '';
  return new Promise(ok => {
    let res = null;
    q('.dh-no').onclick = () => dlg.close();
    dlg.onclick = e => { if (e.target === dlg) dlg.close(); };
    dlg.onclose = () => ok(res);
    q('form').onsubmit = async e => {
      e.preventDefault();
      const si = q('.dh-si');
      si.disabled = true; q('.dh-msg').textContent = 'Guardando…';
      try {
        const r = await enviar({ ...cambio, pin: q('#dhPin').value, recordar: q('#dhRec').checked });
        if (r.ok) { const j = await r.json(); if (j.pase) ponerPase(j.pase); res = j.dias; dlg.close(); }
        else { q('.dh-msg').textContent = textoError(r.status); q('#dhPin').select(); }
      } catch { q('.dh-msg').textContent = textoError(0); }
      si.disabled = false;
    };
    dlg.showModal();
  });
}

/* Devuelve los checks ya actualizados, o null si se cancela o falla. */
export async function marcarHecho(fecha, id, hecho) {
  const cambio = { fecha, id, hecho };
  const pase = leerPase();
  let aviso = '';
  if (pase) {
    try {
      const r = await enviar({ ...cambio, pase });
      if (r.ok) return (await r.json()).dias;
      if (r.status === 401) ponerPase('');            // caducado: se pide el PIN
      else aviso = textoError(r.status);
    } catch { aviso = textoError(0); }
  }
  return pedirPin(cambio, aviso);
}
