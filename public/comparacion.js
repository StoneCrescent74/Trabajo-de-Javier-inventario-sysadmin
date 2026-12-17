const comparisonForm = document.querySelector('#comparison-form');
const comparisonProfiles = document.querySelector('#comparison-profiles');
const comparisonName = document.querySelector('#comparison-name');
const comparisonFeedback = document.querySelector('#comparison-feedback');
const comparisonSummary = document.querySelector('#comparison-summary');
const comparisonRows = document.querySelector('#comparison-results');
const comparisonExport = document.querySelector('#comparison-export');
const comparisonUpdate = document.querySelector('#comparison-update');
let savedProfiles = [];
let lastRequirements = null;
let comparisonSequence = 0;

function resetComparison() {
  comparisonSequence++;
  lastRequirements = null;
  comparisonExport.disabled = true;
  comparisonRows.replaceChildren();
  comparisonSummary.textContent = '';
  comparisonFeedback.textContent = '';
  document.querySelector('#comparison-table').hidden = true;
}

function readRequirements() {
  if (!comparisonForm.reportValidity()) return null;
  const data = Object.fromEntries(new FormData(comparisonForm));
  const programs = [];
  for (const line of data.programas.split('\n').map(line => line.trim()).filter(Boolean)) {
    const [nombre,minima='',...rest] = line.split('|').map(part => part.trim());
    if (!nombre || rest.length) throw new Error('Usa un programa por línea con una versión mínima opcional.');
    programs.push({ nombre,minima });
  }
  for (const key of ['puestos','dias','ram','total','libre']) data[key] = Number(data[key]);
  return {...data,programas:programs};
}

function fillComparison(data) {
  for (const [key,value] of Object.entries(data)) {
    comparisonForm.elements[key].value = key === 'programas'
      ? value.map(p => p.nombre + (p.minima ? ' | ' + p.minima : '')).join('\n') : value;
  }
  resetComparison();
}

function classroomDetails(room) {
  const box = document.createElement('details');
  const label = document.createElement('summary');
  label.textContent = room.nombre + ' · Ver detalles';
  box.append(label);
  const changes = document.createElement('p');
  changes.textContent = 'Equipos activos con puesto que requieren cambios: RAM ' + room.ram + ', capacidad ' +
    room.almacenamiento + ', tipo de disco ' + room.cambiarTipo + ', liberar espacio ' + room.liberar +
    ', instalar software ' + room.software + ', actualizar software ' + room.actualizar + '.';
  box.append(changes);
  const list = document.createElement('ul');
  for (const asset of room.equipos) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = asset.nombre + ' · Ficha';
    button.onclick = async () => {
      if (!inventory.some(a => a.id === asset.id)) await loadAssets();
      if (inventory.some(a => a.id === asset.id)) detail(asset.id);
      else comparisonFeedback.textContent = 'La ficha ya no está disponible.';
    };
    const notes = [...asset.motivos,...asset.pendientes];
    item.append(button, ' · ' + (asset.puesto === null ? 'Sin puesto' : 'Puesto ' + asset.puesto) +
      (asset.codigo ? ' · ' + asset.codigo : '') + ' · ' + (notes.join(' · ') || 'Compatible'));
    list.append(item);
  }
  if (room.equipos.length) box.append(list);
  return box;
}

function renderComparison(rooms) {
  const best = rooms.find(room => room.capacidad !== null);
  const complete = rooms.filter(room => room.faltan === 0);
  if (complete.length) comparisonSummary.textContent = '✓ ' + complete.length + ' aulas cumplen. Primera opción: ' + complete[0].nombre + '.';
  else if (best) {
    const changes = [...new Set(best.equipos.filter(a => a.elegible).flatMap(a => a.intervenciones))];
    comparisonSummary.textContent = 'Ninguna aula cumple. Alternativa más cercana: ' + best.nombre + '. Faltan ' +
      best.faltan + ' puestos compatibles.' + (changes.length ? ' Cambios que evaluar: ' + changes.join(', ') + '.' : '') +
      (best.pendientes ? ' Revisar fichas pendientes de verificación o con datos incompletos.' : '') +
      (best.capacidad < best.solicitados ? ' El plano tiene capacidad insuficiente.' : ' Consulta los puestos y equipos en el detalle.') +
      ' Las ampliaciones requieren comprobar la compatibilidad física.';
  } else comparisonSummary.textContent = rooms.length
    ? 'Ninguna aula tiene capacidad conocida. Configura un plano para poder identificar puestos compatibles.'
    : 'No hay ubicaciones registradas para comparar.';
  for (const room of rooms) {
    const row = comparisonRows.insertRow();
    row.insertCell().append(classroomDetails(room));
    for (const value of [room.capacidad ?? 'Desconocida',room.solicitados,room.disponibles ?? '—',room.faltan ?? '—']) appendCell(row,value);
    const status = row.insertCell();
    status.className = room.faltan === 0 ? 'positive' : room.faltan === null ? 'warning' : 'negative';
    status.textContent = room.faltan === null ? '◷ Desconocido' :
      (room.faltan === 0 ? '✓ Cumple · ' : '✕ No cumple · ') + room.porcentaje + ' %';
    appendCell(row,room.pendientes);
    appendCell(row,room.modificaciones);
  }
  document.querySelector('#comparison-table').hidden = !rooms.length;
}

comparisonForm.onsubmit = async event => {
  event.preventDefault();
  resetComparison();
  const sequence = comparisonSequence;
  try {
    const criteria = readRequirements();
    if (!criteria) return;
    const result = await adminRequest('/api/comparacion','POST',criteria);
    if (sequence !== comparisonSequence) return;
    renderComparison(result.aulas);
    lastRequirements = criteria;
    comparisonExport.disabled = false;
  } catch (error) {
    if (sequence === comparisonSequence) comparisonFeedback.textContent = error.message;
  }
};
comparisonForm.oninput = resetComparison;

comparisonExport.onclick = async () => {
  if (!lastRequirements) return;
  try {
    const response = await fetch('/api/comparacion/exportar',{method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify(lastRequirements)});
    if (!response.ok || response.redirected || !response.headers.get('content-type')?.startsWith('text/csv')) throw new Error();
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'comparacion-aulas.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  } catch { comparisonFeedback.textContent = 'No se pudo descargar la comparación.'; }
};

async function loadComparisonProfiles(selected = '') {
  const user = await userReady;
  savedProfiles = await adminRequest('/api/perfiles-preparacion');
  comparisonProfiles.replaceChildren(new Option('Sin perfil',''),...savedProfiles.map(p => new Option(p.nombre,p.id)));
  comparisonProfiles.value = selected;
  comparisonUpdate.disabled = !comparisonProfiles.value;
  document.querySelector('#comparison-save').hidden = user.rol === 'Lector';
}
comparisonProfiles.onchange = () => {
  const profile = savedProfiles.find(p => p.id === Number(comparisonProfiles.value));
  comparisonUpdate.disabled = !profile;
  comparisonName.value = profile?.nombre || '';
  if (profile) fillComparison(profile.requisitos);
};
async function saveComparisonProfile(edit) {
  try {
    const criteria = readRequirements();
    if (!criteria) return;
    const id = edit ? '/' + comparisonProfiles.value : '';
    const saved = await adminRequest('/api/perfiles-preparacion'+id,edit ? 'PUT' : 'POST',
      {nombre:comparisonName.value,requisitos:criteria});
    await loadComparisonProfiles(saved.id);
    comparisonFeedback.textContent = 'Perfil guardado.';
  } catch (error) { comparisonFeedback.textContent = error.message; }
}
document.querySelector('#comparison-create').onclick = () => saveComparisonProfile(false);
comparisonUpdate.onclick = () => saveComparisonProfile(true);
function clearProfile() {
  comparisonProfiles.value = '';
  comparisonName.value = '';
  comparisonUpdate.disabled = true;
}
document.querySelector('#comparison-clear').onclick = () => {
  comparisonForm.reset();
  clearProfile();
  resetComparison();
};
document.querySelector('#comparison-demo').onclick = () => {
  comparisonForm.reset();
  clearProfile();
  fillComparison({puestos:20,ram:16,total:512,dias:90,programas:[{nombre:'VirtualBox',minima:''}]});
};
loadComparisonProfiles().catch(error => { comparisonFeedback.textContent = error.message; });
