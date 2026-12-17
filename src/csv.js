const { stringify } = require('csv-stringify/sync');
const { todayMadrid } = require('./operations-values');

function decimal(value) {
  if (value==null) return null;
  const text=String(value);
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) throw new TypeError('Decimal CSV inválido.');
  return { decimal:text.replace('.',',') };
}

function csvCell(value) {
  if (value==null) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value==='number') return Number.isFinite(value) ? String(value).replace('.',',') : '';
  if (typeof value==='object' && typeof value.decimal==='string' && /^-?\d+(?:,\d+)?$/.test(value.decimal)) return value.decimal;
  const text=String(value);
  // Spreadsheet clients may ignore leading whitespace, controls and formatting characters.
  return /^[\s\p{Cc}\p{Cf}]*[=+@＝＋＠－−-]|^[\s\p{Cf}]*\p{Cc}/u.test(text) ? "'"+text : text;
}

function reportCSV(rows) {
  return stringify(rows.map(row=>row.map(csvCell)),{delimiter:';',bom:true,record_delimiter:'\r\n'});
}

function sendCSV(res, name, rows, date=todayMadrid()) {
  res.set({'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="${name}-${date}.csv"`});
  res.send(reportCSV(rows));
}
module.exports = { decimal, reportCSV, sendCSV };
