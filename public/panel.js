const byId = id => document.getElementById(id);
const scope = byId('scope');
const criteria = byId('criteria');
let reportRows = [];

function updatePanel() {
  const active = inventory.filter(a => a.estado === 'Activo').length;
  const pending = inventory.filter(a => revision(a) !== 'Vigente').length;
  const rooms = [...new Set(inventory.map(roomName))].sort();
  const metrics = { Equipos: inventory.length, Activos: active, 'Por verificar': pending,
    'En mantenimiento': inventory.filter(a => a.estado === 'En mantenimiento').length };
  byId('metrics').replaceChildren();
  for (const [label, count] of Object.entries(metrics)) {
    const item = document.createElement('div');
    const number = document.createElement('strong');
    number.textContent = count;
    item.append(label, number);
    byId('metrics').append(item);
  }
  const previous = scope.value;
  scope.replaceChildren(new Option('Todos los lugares', ''), ...rooms.map(name => new Option(name, name)));
  if (rooms.includes(previous)) scope.value = previous;
  renderReport();
  if (!byId('archivo').hidden) loadArchive();
}

function renderReport() {
  const rules = { ram: Number(byId('minimum').value), days: Number(byId('days').value),
    program: byId('program').value.trim() };
  const totals = { 'Cumple': 0, 'No cumple': 0, 'Faltan datos': 0 };
  byId('results').replaceChildren();
  byId('save-report').disabled = true;
  if (!criteria.checkValidity()) {
    byId('totals').textContent = 'Revisa la RAM mínima y los días de vigencia.';
    return;
  }
  reportRows = [['Equipo','Destino','Resultado','Motivo','ID','RAM mínima','Programa','Días','Verificado']];
  for (const a of inventory) {
    if (scope.value && roomName(a) !== scope.value) continue;
    const { status, reason } = evaluateAsset(a, rules);
    totals[status]++;
    const values = [a.nombre, roomName(a), status, reason];
    reportRows.push([...values, a.id, rules.ram, rules.program, rules.days, a.verificado_en]);
    const row = byId('results').insertRow();
    values.forEach(value => appendCell(row, value));
    row.cells[2].className = status === 'Cumple' ? 'positive' : status === 'No cumple' ? 'negative' : 'warning';
  }
  byId('totals').textContent = Object.entries(totals).map(([label, count]) => label + ' · ' + count).join('     /     ');
  byId('save-report').disabled = reportRows.length < 2;
}

criteria.oninput = renderReport;
criteria.onsubmit = event => event.preventDefault();
byId('save-report').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([reportCSV(reportRows)], { type:'text/csv;charset=utf-8' }));
  link.download = 'preparacion.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
byId('revision').onchange = refresh;
byId('clear').onclick = () => {
  search.querySelectorAll('input').forEach(input => { input.value = ''; });
  byId('revision').value = '';
  statusFilter.value = 'Todos';
  refresh();
};

function detail(id) {
  const a = inventory.find(item => item.id === Number(id));
  const date = value => value ? new Date(value).toLocaleString('es-ES') : 'Sin registrar';
  const dialog = byId('history');
  dialog.querySelector('h2').textContent = a.nombre + ' · #' + id;
  dialog.querySelector('pre').textContent = [
    a.tipo + ' · ' + a.estado, roomName(a), a.direccion_ip || 'IP sin asignar', a.sistema_operativo,
    hardware(a), 'Capacidad total · ' + (a.almacenamiento_total_gb ?? 'Sin registrar') + ' GB',
    'Espacio libre · ' + (a.almacenamiento_libre_gb ?? 'Sin registrar') + ' GB',
    'Tipo de almacenamiento · ' + (a.almacenamiento_tipo ?? 'Sin registrar'),
    'Virtualización · ' + (a.virtualizacion ?? 'Sin registrar'), 'Serie · ' + (a.serie || '—'), a.software || 'Software sin registrar',
    'Alta · ' + date(a.creado_en), 'Última modificación · ' + date(a.modificado_en),
    'Verificación · ' + date(a.verificado_en) + ' · ' + revision(a),
  ].join('\n\n');
  dialog.showModal();
}

async function changeState(id, action) {
  try {
    const res = await fetch('/api/activos/' + id + '/' + action, { method: 'POST' });
    if (!res.ok || res.redirected) throw new Error();
    await loadAssets();
  } catch {
    listFeedback.textContent = 'No se pudo completar la acción. Recarga el inventario.';
  }
}

async function loadArchive() {
  const box = byId('archived');
  try {
    const rows = await (await fetch('/api/archivados')).json();
    box.textContent = rows.length ? '' : 'Sin equipos archivados.';
    for (const a of rows) {
      const item = document.createElement('p');
      const restore = createActionButton('Restaurar', 'restore');
      restore.onclick = () => changeState(a.id, 'restaurar');
      item.append(a.nombre + ' · #' + a.id + ' ', restore);
      box.append(item);
    }
  } catch { box.textContent = 'No se pudo cargar el archivo.'; }
}
const sections = ['equipos', 'ficha', 'informe', 'archivo', 'administracion', 'ubicaciones', 'operaciones'];
function showSection(id, push = true) {
  if (!sections.includes(id)) id = 'equipos';
  if (currentUser && ((id === 'ficha' && currentUser.rol === 'Lector') ||
      (['archivo','administracion'].includes(id) && currentUser.rol !== 'Administrador'))) id = 'equipos';
  if (push && location.hash !== '#' + id) window.history.pushState(null, '', '#' + id);
  for (const section of sections) {
    byId(section).hidden = section !== id;
    const link = document.querySelector('.tabs a[href="#' + section + '"]');
    if (section === id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  byId('metrics').hidden = id !== 'equipos';
  if (id === 'archivo') loadArchive();
  if (id === 'informe') renderReport();
  if (id === 'operaciones') document.dispatchEvent(new Event('mostrar-operaciones'));
  if (id === 'ubicaciones') document.dispatchEvent(new Event('mostrar-ubicaciones'));
  window.scrollTo(0, 0);
}
window.addEventListener('popstate', () => showSection(location.hash.slice(1), false));
document.querySelectorAll('.tabs a').forEach(link => {
  link.onclick = event => {
    event.preventDefault();
    if (link.hash === '#ficha' && editingAssetId) resetAssetForm();
    showSection(link.hash.slice(1));
  };
});
showSection(location.hash.slice(1), false);
byId('json-file').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  try {
    if (file.size > 100000) throw new Error();
    const data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    const keys = ['nombre','tipo','marca','modelo','serie','procesador','ram_gb','gpu',
      'almacenamiento','sistema_operativo','direccion_ip','software'];
    if (!data || typeof data.nombre !== 'string' || !data.nombre.trim()) throw new Error();
    for (const key of Object.keys(data)) {
      if (!keys.includes(key) || (typeof data[key] !== 'string' &&
          !(key === 'ram_gb' && Number.isInteger(data[key])))) throw new Error();
      if (String(data[key]).length > (key === 'software' ? 8000 : 120)) throw new Error();
    }
    resetAssetForm();
    for (const [key, value] of Object.entries(data)) assetForm.elements.namedItem(key).value = value;
    setFormMessage('Borrador importado. Comprueba los campos y pulsa Añadir equipo.');
  } catch { setFormMessage('JSON no válido. Usa el formato del recolector y un máximo de 100 KB.'); }
};
loadAssets();
