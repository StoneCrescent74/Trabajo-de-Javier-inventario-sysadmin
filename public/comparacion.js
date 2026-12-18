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
  document.querySelector('#budget').hidden=true;
  clearBudget();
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
    byId('budget-room').replaceChildren(...result.aulas.map(r=>new Option(r.nombre,r.id)));
    byId('budget').hidden=!result.aulas.length;
    comparisonExport.disabled = false;
  } catch (error) {
    if (sequence === comparisonSequence) comparisonFeedback.textContent = error.message;
  }
};
comparisonForm.oninput = resetComparison;

comparisonExport.onclick = async () => {
  if (!lastRequirements) return;
  try {
    await downloadCSV('/api/comparacion/exportar',{method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify(lastRequirements)});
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

const budgetForm=byId('budget-form');
let quoteSequence=0;
function clearBudget(){
  quoteSequence++;
  byId('budget-lines').replaceChildren();
  byId('budget-csv').hidden=true;
  byId('budget-note').textContent='';
}
function budgetRequest(){
  const precios=Object.fromEntries([...new FormData(budgetForm)].map(([k,v])=>[k.replace(/^precio_/,''),v.trim()]));
  return {precios,aula:Number(byId('budget-room').value),requisitos:lastRequirements};
}
budgetForm.oninput=clearBudget;
budgetForm.onsubmit=async event=>{
  event.preventDefault();
  clearBudget();
  const sequence=quoteSequence;
  const note=byId('budget-note');
  note.textContent='Calculando…';
  try {
    const result=await adminRequest('/api/presupuesto','POST',budgetRequest());
    if(sequence!==quoteSequence) return;
    const price=value=>value===null?'Pendiente':value.replace('.',',')+' €';
    note.textContent=(result.complete?'Total estimado · ':'Presupuesto incompleto · Parcial conocido · ')+price(result.known);
    const box=byId('budget-lines');
    if(result.lines.length) box.append(opsTable(['Componente','Cantidad','Unitario','Subtotal','Equipos'],
      result.lines.map(l=>[l.label,l.count,price(l.price),price(l.subtotal),l.names.join(', ')])));
    for(const text of result.pending) box.append(element('p',text,'warning'));
    byId('budget-csv').hidden=false;
  } catch(error){ if(sequence===quoteSequence) note.textContent=error.message; }
};
byId('budget-csv').onclick=()=>downloadCSV('/api/presupuesto/csv',{method:'POST',
  headers:{'content-type':'application/json'},body:JSON.stringify(budgetRequest())})
  .catch(error=>byId('budget-note').textContent=error.message);
