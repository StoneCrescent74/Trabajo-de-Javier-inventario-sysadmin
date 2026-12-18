const { validDate } = require('./management-validation');
const interventionStates = ['Pendiente','En curso','En espera','Resuelta','Cancelada'];
const priorities = ['Baja','Media','Alta','Urgente'];
const classes = ['Avería','Preventiva','Mejora'];

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function id(value, optional = false) {
  if (optional && (value === null || value === undefined || value === '')) return null;
  if (!['string','number'].includes(typeof value) || !/^\d{1,10}$/.test(String(value)) ||
      Number(value) < 1 || Number(value) > 2147483647) fail(400,'Identificador inválido.');
  return Number(value);
}

function text(value, max, required = false) {
  if ((value == null || value === '') && !required) return null;
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim()))
    fail(400,'Revisa el texto de los campos.');
  return value.trim() || null;
}

function choice(value, options) {
  if (!options.includes(value)) fail(400,'Opción inválida.');
  return value;
}

function boolean(value) {
  if (typeof value !== 'boolean') fail(400,'Valor de selección inválido.');
  return value;
}

function date(value, required = false) {
  if ((value == null || value === '') && !required) return null;
  if (typeof value !== 'string' || !validDate(value)) fail(400,'Fecha inválida.');
  return value;
}

function money(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{1,10}(?:[.,]\d{1,2})?$/.test(value.trim()))
    fail(400,'Introduce un importe en euros con un máximo de dos decimales.');
  return value.trim().replace(',','.');
}

function expiry(body) {
  const sinCaducidad = boolean(body.sin_caducidad);
  const due = date(body.vencimiento);
  if (sinCaducidad && due) fail(400,'Una fecha de vencimiento y la opción sin caducidad son excluyentes.');
  return [due,sinCaducidad];
}

function todayMadrid(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(now);
  return ['year','month','day'].map(key=>parts.find(part=>part.type===key).value).join('-');
}

function expiryStatus(due, perpetual, today = todayMadrid()) {
  if (perpetual) return { estado:'Sin caducidad',dias:null };
  if (!due) return { estado:'Fecha desconocida',dias:null };
  const days = (Date.parse(due+'T00:00:00Z') - Date.parse(today+'T00:00:00Z')) / 86400000;
  const status = days < 0 ? 'Caducado' : days <= 14 ? 'Crítico' : days <= 30 ? 'Próximo' :
    days <= 90 ? 'Preventivo' : 'Vigente';
  return { estado:status,dias:days };
}

module.exports = { interventionStates, priorities, classes, fail, id, text, choice, boolean, date, money, expiry, todayMadrid, expiryStatus };
