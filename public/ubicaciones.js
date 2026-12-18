const locationChoice = document.querySelector('#location-choice');
const locationEditor = document.querySelector('#location-editor');
const moveForm = document.querySelector('#move-form');
const moveRows = document.querySelector('#move-rows');
const moveConfirm = document.querySelector('#move-confirm');
const locationFeedback = document.querySelector('#location-feedback');
const movePreview = document.querySelector('#move-preview');
const layoutFields = [...locationFields, 'filas', 'columnas', 'primer_puesto'];
let locations = [];
let moveDraft = null;
let previewRevision = 0;

function clearPreview() {
  previewRevision++;
  moveDraft = null;
  moveConfirm.disabled = true;
  movePreview.replaceChildren();
}
function renderLocation() {
  const room = locations.find(item => item.id === Number(locationChoice.value));
  const grid = document.querySelector('#location-grid');
  grid.replaceChildren();
  const description = document.querySelector('#location-capacity');
  const unassigned = inventory.filter(a => a.ubicacion_id == null);
  document.querySelector('#location-unassigned').textContent = 'Sin ubicación (' + unassigned.length + ') · ' +
    (unassigned.map(a => a.nombre).join(', ') || 'Ninguno');
  if (room) {
    const occupied = new Map(room.equipos.filter(a => a.puesto !== null).map(a => [a.puesto, a]));
    const count = room.filas * room.columnas;
    const without = room.equipos.filter(a => a.tipo !== 'Máquina virtual' && a.puesto === null);
    const virtual = room.equipos.filter(a => a.tipo === 'Máquina virtual');
    description.textContent = count
      ? (count - occupied.size) + ' libres · ' + occupied.size + ' ocupados · ' + count + ' puestos'
      : 'Ubicación sin plano de puestos.';
    for (const [label, items] of [['Físicos sin puesto', without], ['Máquinas virtuales', virtual]]) {
      if (items.length) description.append(' · ' + label + ' (' + items.length + ') · ' + items.map(a => a.nombre).join(', '));
    }
    grid.style.setProperty('--columns', room.columnas || 1);
    for (let slot = 1; slot <= count; slot++) {
      const asset = occupied.get(slot);
      const item = document.createElement('li');
      item.className = asset ? 'occupied-slot' : 'free-slot';
      item.textContent = 'Puesto ' + (room.primer_puesto + slot - 1) + ' · ' + (asset ? asset.nombre : 'Libre');
      grid.append(item);
    }
  } else description.textContent = 'Selecciona una ubicación para ver sus puestos.';
  const edit = room && !locationEditor.elements.nueva.checked;
  for (const key of layoutFields) locationEditor.elements[key].value =
    edit ? room[key] : key === 'primer_puesto' ? 1 : ['filas','columnas'].includes(key) ? 0 : '';
  document.dispatchEvent(new Event('ubicacion-editor-rendered'));
}

async function loadLocations(selected = locationChoice.value) {
  const user = await userReady;
  locations = await adminRequest('/api/ubicaciones');
  locationEditor.hidden = user.rol !== 'Administrador';
  moveForm.hidden = user.rol === 'Lector';
  locationChoice.replaceChildren(new Option('Seleccionar ubicación', ''), ...locations.map(room => new Option(roomName(room), room.id)));
  locationChoice.value = locations.some(room => String(room.id) === String(selected)) ? selected : '';
  renderLocation();
  if (!moveRows.children.length) addMove();
}

function addMove() {
  const row = document.createElement('fieldset');
  const fields = {};
  for (const [key,label] of [['asset','Equipo'],['room','Destino'],['slot','Puesto'],['host','Servidor anfitrión']]) {
    fields[key] = document.createElement('select');
    const wrapper = document.createElement('label');
    wrapper.append(label, fields[key]);
    row.append(wrapper);
  }
  fields.asset.required = true;
  fields.asset.add(new Option('Seleccionar equipo',''));
  for (const a of inventory) fields.asset.add(new Option(a.nombre + ' · ' + a.tipo, a.id));
  fields.room.add(new Option('Sin ubicación',''));
  for (const room of locations) fields.room.add(new Option(roomName(room),room.id));
  fields.host.add(new Option('Sin anfitrión',''));
  for (const a of inventory.filter(a => a.tipo === 'Servidor')) fields.host.add(new Option(a.nombre,a.id));
  function updateSlots() {
    const room = locations.find(u => u.id === Number(fields.room.value));
    const a = inventory.find(item => item.id === Number(fields.asset.value));
    fields.slot.replaceChildren(new Option('Sin puesto',''));
    if (room && a?.tipo !== 'Máquina virtual') {
      for (let i=1; i<=room.filas*room.columnas; i++) {
        const occupant = room.equipos.find(item => item.puesto === i);
        fields.slot.add(new Option(String(room.primer_puesto+i-1) + (occupant ? ' · ' + occupant.nombre : ' · Libre'),i));
      }
    }
    fields.slot.disabled = a?.tipo === 'Máquina virtual';
    fields.host.disabled = a?.tipo !== 'Máquina virtual';
  }
  fields.asset.onchange = () => {
    const a = inventory.find(item => item.id === Number(fields.asset.value));
    fields.room.value = a?.ubicacion_id ?? '';
    fields.host.value = a?.anfitrion_id ?? '';
    updateSlots();
    fields.slot.value = a?.puesto ?? '';
  };
  fields.room.onchange = updateSlots;
  updateSlots();
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Quitar';
  remove.onclick = () => { row.remove(); clearPreview(); };
  row.append(remove);
  row.readMove = () => {
    const a = inventory.find(item => item.id === Number(fields.asset.value));
    return { id:a.id, version:a.version, ubicacion_id:Number(fields.room.value)||null, puesto:Number(fields.slot.value)||null,
      ...(fields.host.disabled ? {} : { anfitrion_id:Number(fields.host.value)||null }) };
  };
  moveRows.append(row);
}

locationChoice.onchange = renderLocation;
locationEditor.elements.nueva.onchange = renderLocation;
locationEditor.onsubmit = async event => {
  event.preventDefault();
  const id = locationEditor.elements.nueva.checked ? '' : locationChoice.value;
  const data = Object.fromEntries(new FormData(locationEditor));
  for (const key of ['filas','columnas','primer_puesto']) data[key] = Number(data[key]);
  try {
    const room = await adminRequest('/api/ubicaciones' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', data);
    locationEditor.elements.nueva.checked = false;
    await loadAssets();
    moveRows.replaceChildren();
    clearPreview();
    await loadLocations(room.id);
    locationFeedback.textContent = 'Ubicación guardada.';
  } catch (error) { locationFeedback.textContent = error.message; }
};
document.querySelector('#move-add').onclick = () => { addMove(); clearPreview(); };
moveForm.oninput = clearPreview;
moveForm.onsubmit = async event => {
  event.preventDefault();
  clearPreview();
  const revision = previewRevision;
  try {
    const draft = { motivo: moveForm.elements.motivo.value, equipos:[...moveRows.children].map(row => row.readMove()) };
    const changes = await adminRequest('/api/traslados/previsualizar','POST',draft);
    if (!changes || revision !== previewRevision) return;
    const label = a => (a.lugar || 'Sin ubicación') + (a.numero == null ? '' : ' · Puesto ' + a.numero);
    for (const { origen, destino } of changes) {
      const line = document.createElement('li');
      line.textContent = origen.nombre + ' · ' + label(origen) + ' → ' + label(destino);
      if (origen.anfitrion_id !== destino.anfitrion_id) {
        const host = id => inventory.find(a => a.id === id)?.nombre || 'Sin anfitrión';
        line.append(' · Anfitrión: ' + host(origen.anfitrion_id) + ' → ' + host(destino.anfitrion_id));
      }
      movePreview.append(line);
    }
    moveDraft = draft;
    moveConfirm.disabled = false;
    locationFeedback.textContent = 'Revisa el traslado antes de confirmar.';
  } catch (error) { locationFeedback.textContent = error.message; }
};
moveConfirm.onclick = async () => {
  if (!moveDraft) return;
  const draft = moveDraft;
  clearPreview();
  try {
    await adminRequest('/api/traslados','POST',draft);
    await loadAssets();
    moveRows.replaceChildren();
    moveForm.reset();
    await loadLocations();
    locationFeedback.textContent = 'Traslado registrado.';
  } catch (error) { locationFeedback.textContent = error.message; }
};
document.addEventListener('mostrar-ubicaciones', async event => {
  try {
    await loadAssets();
    moveRows.replaceChildren();
    clearPreview();
    await loadLocations();
    if(event.detail==='trasladar' && !moveForm.hidden) moveForm.scrollIntoView();
    if(event.detail==='libres'){
      const box=byId('vacancies');
      box.replaceChildren(element('h3','Puestos libres por ubicación'));
      let total=0;
      for(const room of locations){
        const used=new Set(room.equipos.map(a=>a.puesto));
        const free=[];
        for(let i=1;i<=room.filas*room.columnas;i++) if(!used.has(i)) free.push(room.primer_puesto+i-1);
        if(free.length) box.append(element('p',roomName(room)+' · '+free.length+' libres · '+free.join(', ')));
        total+=free.length;
      }
      box.append(element('strong',locations.some(r=>r.filas*r.columnas) ? total+' puestos libres en planos configurados' : 'No hay planos configurados. Capacidad desconocida.'));
    }
  } catch (error) { locationFeedback.textContent = error.message; }
});
