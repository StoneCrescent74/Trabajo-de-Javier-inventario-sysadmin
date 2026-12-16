function revision(a, days = 90, now = Date.now()) {
  if (!a.verificado_en) return 'Sin verificar';
  return now - Date.parse(a.verificado_en) <= days * 86400000 ? 'Vigente' : 'Revisar';
}

function evaluateAsset(a, { ram, program, days }) {
  const missing = [];
  const failures = [];
  if (a.estado !== 'Activo') failures.push(a.estado);
  const check = revision(a, days);
  if (check !== 'Vigente') missing.push(check);
  if (ram && !a.ram_gb) missing.push('RAM desconocida');
  else if (a.ram_gb < ram) failures.push('RAM insuficiente');
  if (program) {
    const names = (a.software || '').split('\n').map(line => line.split('|')[0].trim().toLowerCase());
    if (!a.software) missing.push('Software desconocido');
    else if (!names.includes(program.trim().toLowerCase())) failures.push('Programa no registrado');
  }
  const status = failures.length ? 'No cumple' : missing.length ? 'Faltan datos' : 'Cumple';
  return { status, reason: [...failures, ...missing].join(' · ') || 'Requisitos registrados satisfechos' };
}

function reportCSV(rows) {
  function cell(value) {
    const text = String(value ?? '');
    const safe = /^\s*[=+@＝＋＠－-]|^[\t\r\n]/u.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}

if (typeof module !== 'undefined') module.exports = { revision, evaluateAsset, reportCSV };
