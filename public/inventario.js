const assetForm = document.querySelector('#asset-form');
const assetRows = document.querySelector('#asset-rows');
const statusFilter = document.querySelector('#status-filter');
const formFeedback = document.querySelector('#form-feedback');
const listFeedback = document.querySelector('#list-feedback');
const submitButton = document.querySelector('#submit-asset');
const cancelEditButton = document.querySelector('#cancel-edit');
const exportButton = document.querySelector('#export-assets');
let editingAssetId = null;
let editingVersion = null;
let currentUser = null;
const userReady = fetch('/api/me').then(async response => {
  if (!response.ok || response.redirected) throw new Error('Inicia sesión de nuevo.');
  currentUser = await response.json();
  const org=document.createElement('strong');
  org.textContent=currentUser.nombre;
  document.querySelector('#identity').append(org,'Usuario #'+currentUser.usuario_id+' · '+currentUser.rol);
  document.querySelectorAll('[data-write]').forEach(el=>el.hidden=currentUser.rol==='Lector');
  document.querySelectorAll('[data-admin]').forEach(el=>el.hidden=currentUser.rol!=='Administrador');
  return currentUser;
});

function setFormMessage(message) {
  formFeedback.textContent = message;
}

function appendCell(row, value) {
  const cell = document.createElement('td');
  cell.textContent = value;
  row.append(cell);
}

function createActionButton(label, action, className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.dataset.action = action;
  button.className = `row-action ${className}`.trim();
  return button;
}

const selectedLabels=new Set();
function updateLabels(){
  const link=document.querySelector('#labels');
  link.hidden=!selectedLabels.size;
  link.href='/etiquetas?ids='+[...selectedLabels].join(',');
  link.textContent='Etiquetas QR ('+selectedLabels.size+')';
}
function renderAssets(assets) {
  const visibleIds=new Set(assets.map(a=>a.id));
  for(const id of selectedLabels) if(!visibleIds.has(id)) selectedLabels.delete(id);
  updateLabels();
  assetRows.replaceChildren();

  if (!assets.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 9;
    cell.textContent = 'No hay equipos que mostrar.';
    row.append(cell);
    assetRows.append(row);
    return;
  }

  const counts = new Map();
  for (const a of inventory) {
    if (a.direccion_ip) counts.set(a.direccion_ip, (counts.get(a.direccion_ip) || 0) + 1);
  }
  for (const asset of assets) {
    const row = document.createElement('tr');
    row.dataset.id = asset.id;
    appendCell(row, asset.nombre);
    const check=document.createElement('input');
    check.type='checkbox';
    check.checked=selectedLabels.has(asset.id);
    check.setAttribute('aria-label','Etiqueta QR de '+asset.nombre);
    check.onchange=()=>{
      if(check.checked && selectedLabels.size>=50){
        check.checked=false;
        listFeedback.textContent='Selecciona hasta 50 equipos por impresión.';
        return;
      }
      if(check.checked) selectedLabels.add(asset.id);
      else selectedLabels.delete(asset.id);
      updateLabels();
    };
    row.cells[0].prepend(check,' ');
    appendCell(row, asset.tipo);
    appendCell(row, (asset.direccion_ip || 'Sin asignar') +
      (counts.get(asset.direccion_ip) > 1 ? ' · IP duplicada' : ''));
    appendCell(row, asset.sistema_operativo);
    const status = row.insertCell();
    const verification = revision(asset);
    for (const [label, value, icon, style] of [
      ['Operativo', asset.estado, asset.estado === 'Activo' ? '●' : '■', asset.estado === 'Activo' ? 'positive' : 'negative'],
      ['Verificación', verification, verification === 'Vigente' ? '✓' : '◷', verification === 'Vigente' ? 'positive' : 'warning'],
    ]) {
      const badge = document.createElement('span');
      badge.className = 'asset-status ' + style;
      badge.textContent = icon + ' ' + label + ' · ' + value;
      status.append(badge);
    }
    appendCell(row,roomName(asset));
    appendCell(row,asset.ram_gb ?? '—');
    appendCell(row,[hardware({...asset,ram_gb:null}),asset.serie,asset.software].filter(Boolean).join('\n'));

    const actions = document.createElement('td');
    actions.className = 'actions';
    actions.append(
      createActionButton('Ficha', 'detail'),
    );
    if (currentUser?.rol !== 'Lector') actions.append(createActionButton('Editar', 'edit'));
    const secondary=document.createElement('details');
    secondary.className='secondary-actions';
    const summary=document.createElement('summary');
    summary.textContent='Más acciones';
    summary.setAttribute('aria-label','Más acciones de '+asset.nombre);
    secondary.append(summary);
    if(currentUser?.rol!=='Lector') secondary.append(createActionButton('Verificar','verify'));
    secondary.append(createActionButton('Historial','history'),createActionButton('Reparaciones','maintenance'));
    if(currentUser?.rol==='Administrador') secondary.append(createActionButton('Archivar','delete','delete-button'));
    actions.append(secondary);
    row.append(actions);
    assetRows.append(row);
  }
}

async function loadAssets() {
  listFeedback.textContent = '';

  try {
    await userReady;
    const response = await fetch('/api/activos');
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudieron cargar los equipos.');
    inventory = result;
    await fillLocations();
    updatePanel();
    refresh();
  } catch (error) {
    listFeedback.textContent = 'No se pudieron cargar los equipos. Recarga la página.';
    assetRows.replaceChildren();
  }
}

function resetAssetForm() {
  readonlyDraft=false;
  for(const fieldset of assetForm.querySelectorAll('fieldset')) fieldset.disabled=false;
  submitButton.disabled=currentUser?.rol==='Lector';
  document.querySelector('#role-notice').hidden=true;
  editingAssetId = null;
  editingVersion = null;
  assetForm.reset();
  submitButton.textContent = 'Añadir equipo';
  cancelEditButton.hidden = true;
  setFormMessage('');
}

assetForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setFormMessage('');

  if (submitButton.disabled || currentUser.rol==='Lector') return;
  submitButton.disabled=true;
  const asset = Object.fromEntries(new FormData(assetForm));
  const isEditing = editingAssetId !== null;
  if (isEditing) asset.version = editingVersion;
  else if (importCreateToken) asset.token_importacion = importCreateToken;
  const url = isEditing ? `/api/activos/${editingAssetId}` : '/api/activos';

  try {
    const response = await fetch(url, {
      method: isEditing ? 'PUT' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(asset),
    });
    const result = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo guardar el equipo.');

    clearImport();
    resetAssetForm();
    await loadAssets();
    if (!listFeedback.textContent) {
      const duplicates = result.direccion_ip && inventory.filter(a => a.direccion_ip === result.direccion_ip).length > 1;
      listFeedback.textContent = result.nombre + ' guardado.' + (duplicates ? ' Atención · IP duplicada.' : '');
      showSection('equipos');
    }
  } catch (error) {
    setFormMessage(error.message);
    formFeedback.scrollIntoView({block:"center"});
  } finally {submitButton.disabled=currentUser?.rol==='Lector';}
});

assetRows.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const row = button.closest('tr');
  const assetId = row.dataset.id;

  if (button.dataset.action === 'detail') return detail(assetId);
  if (button.dataset.action === 'verify') {
    if (window.confirm('¿Has comprobado personalmente los datos de este equipo?')) await changeState(assetId, 'verificar');
    return;
  }
  if (button.dataset.action === 'maintenance') return openMaintenance(assetId);
  if (button.dataset.action === 'history') return showHistory(assetId);
  if (button.dataset.action === 'edit') {
    const response = await fetch('/api/activos');
    if (!response.ok) {
      listFeedback.textContent = 'No se pudo cargar el equipo para editar.';
      return;
    }
    const assets = await response.json();
    const asset = assets.find((item) => String(item.id) === assetId);
    if (!asset) return;

    clearImport();
    showSection('ficha');
    editingAssetId = asset.id;
    editingVersion = asset.version;
    for (const [field, value] of Object.entries(asset)) {
      const input = assetForm.elements.namedItem(field);
      if (input) input.value = value ?? '';
    }
    loadPlaces();
    submitButton.textContent = 'Guardar cambios';
    cancelEditButton.hidden = false;
    setFormMessage(`Editando ${asset.nombre}.`);
    assetForm.elements.namedItem('nombre').focus();
    return;
  }

  if (button.dataset.action === 'delete') {
    const name = row.cells[0].textContent;
    if (!window.confirm(`¿Archivar el equipo «${name}»?`)) return;

    try {
      const response = await fetch(`/api/activos/${assetId}`, { method: 'DELETE' });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || 'no se pudo archivar el equipo.');
      }
      if (String(editingAssetId) === assetId) resetAssetForm();
      await loadAssets();
    } catch (error) {
      listFeedback.textContent = error.message;
    }
  }
});

statusFilter.addEventListener('change', refresh);
document.querySelector('#asset-page-size').addEventListener('change',()=>refresh());
cancelEditButton.addEventListener('click', () => { resetAssetForm(); showSection('equipos'); });
async function downloadCSV(url, options) {
  return downloadFile(url,'text/csv',options);
}
async function downloadFile(url,type,options) {
  const response = await fetch(url,options);
  if (!response.ok || response.redirected || !response.headers.get('content-type')?.startsWith(type))
    throw new Error('No se pudo descargar el informe. Comprueba los permisos y criterios del informe.');
  const urlObject = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = urlObject;
  link.download = response.headers.get('content-disposition')?.match(/filename="([a-z0-9-]+\.(?:csv|md|json))"/i)?.[1] || 'informe.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(urlObject),1000);
}
async function downloadInventory(url) {
  listFeedback.textContent = '';
  try { await downloadCSV(url); }
  catch (error) { listFeedback.textContent=error.message; }
}
exportButton.onclick=()=>downloadInventory('/api/exportaciones/inventario');
document.querySelector('#export-filtered').onclick=()=>{
  const params=new URLSearchParams({...inventoryFilters(),estado:statusFilter.value,revision:document.querySelector('#revision').value});
  return downloadInventory('/api/exportaciones/filtrados?' + params);
};
document.querySelector('#export-specialized').onclick=()=>downloadInventory(
  '/api/exportaciones/' + document.querySelector('#specialized-report').value);

let inventory = [];
const search = document.querySelector('#search');
search.addEventListener('input', refresh);

function inventoryFilters() {
  return {...panelFilter,...Object.fromEntries([...search.querySelectorAll('input')].map(input=>[input.name,input.value]))};
}

let panelFilter={};
function refresh(event) {
  if(event) saveFilters();
  const query = inventoryFilters();
  const check = document.querySelector('#revision').value;
  const visible = filterAssets(inventory, statusFilter.value, query).filter(a =>
    !check || (check === 'Pendientes' ? revision(a) !== 'Vigente' : revision(a) === check));
  document.querySelector('#matches').textContent = visible.length + ' de ' + inventory.length;
  renderAssets(visible);
  tableControls(assetRows.closest("table"));
  const container = document.querySelector('#rooms');
  container.replaceChildren();
  for (const [name, room] of groupRooms(visible)) {
    const section = document.createElement('section');
    const bar = document.createElement('meter');
    bar.max = visible.length;
    bar.value = room.count;
    section.append(name + ' · ' + room.count + ' ', bar);
    for (const [profile, count] of room.profiles) {
      const line = document.createElement('p');
      line.textContent = count + ' × ' + profile;
      section.append(line);
    }
    container.append(section);
  }
}

function describeChange({ fecha, antes, despues, traslado, autor_id, autor, accion }) {
  const date = new Date(fecha).toLocaleString('es-ES');
  const changes = [];
  if (accion === 'importacion_json') changes.push('Importación JSON · Autor usuario #' + autor_id + (autor ? ' · ' + autor : ''));
  if (traslado) {
    const place = entry => (entry.lugar || 'Sin ubicación') + (entry.numero === null ? '' : ' · Puesto ' + entry.numero);
    changes.push('Traslado · ' + place(traslado.origen) + ' → ' + place(traslado.destino));
    if (traslado.motivo) changes.push('Motivo · ' + traslado.motivo);
    if (autor_id) changes.push('Autor · Usuario #' + autor_id);
  }
  for (const [key, value] of Object.entries(despues)) {
    if (['id', 'usuario_id', 'modificado_en', 'creado_en'].includes(key) || antes?.[key] === value) continue;
    if (!antes && !value) continue;
    if (key === 'verificado_en') { changes.push(value ? '✓ Verificación confirmada' : 'Requiere nueva verificación'); continue; }
    changes.push(key + ': ' + (antes?.[key] ?? '—') + ' → ' + (value ?? '—'));
  }
  return date + (antes ? ' · Cambio' : ' · Alta') + '\n' + changes.join('\n');
}

async function showHistory(id) {
  const dialog = document.querySelector('#history');
  byId('profile').replaceChildren();
  try {
    const response = await fetch('/api/activos/' + id + '/historial');
    if (!response.ok) throw new Error();
    const rows = await response.json();
    dialog.querySelector('h2').textContent = 'Historial · ' + inventory.find(a => a.id === Number(id)).nombre;
    dialog.querySelector('pre').textContent = rows.map(describeChange).join('\n\n') || 'Sin cambios registrados.';
    dialog.showModal();
  } catch {
    listFeedback.textContent = 'No se pudo consultar el historial.';
  }
}

const reuse = document.querySelector('#reuse');
let existingLocations=[];
async function fillLocations() {
  const sites = new Set(inventory.map(a => a.edificio).filter(Boolean));
  document.querySelector("#sites").replaceChildren(...Array.from(sites, site => new Option(site, site)));
  reuse.replaceChildren(new Option('Elegir destino…', ''));
  const seen = new Set();
  try {existingLocations=await adminRequest('/api/ubicaciones');} catch {existingLocations=[];}
  for (const asset of [...existingLocations,...inventory]) {
    if (!locationFields.some(key => asset[key]) || seen.has(roomName(asset))) continue;
    seen.add(roomName(asset));
    reuse.add(new Option(roomName(asset), existingLocations.includes(asset)?'room:'+asset.id:'asset:'+asset.id));
  }
}

reuse.addEventListener('change', () => {
  const source = [...existingLocations.map(a=>['room:'+a.id,a]),...inventory.map(a=>['asset:'+a.id,a])].find(([key])=>key===reuse.value)?.[1];
  for (const field of locationFields) {
    assetForm.elements.namedItem(field).value = source?.[field] ?? '';
  }
  loadPlaces();
  reuse.value = '';
});
document.querySelector("#clear-location").onclick = () => {
  for (const key of locationFields) {
    assetForm.elements.namedItem(key).value = "";
  }
  loadPlaces();
  assetForm.elements.namedItem("pais").focus();
};

// Cross-field errors are recoverable without losing a draft.
function validateDraft() {
  const f=assetForm.elements;
  const purchased=f.fecha_compra.value;
  const total=f.almacenamiento_total_gb.value;
  const errors=[
    [f.fin_garantia,purchased && f.fin_garantia.value && f.fin_garantia.value<purchased,'La garantía debe finalizar en la fecha de compra o después.'],
    [f.almacenamiento_libre_gb,total!=='' && Number(f.almacenamiento_libre_gb.value)>Number(total),'El espacio libre supera la capacidad total.'],
    [f.software,f.software.value.trim() && !f.software.value.trim().split('\n').every(line=>/^[^|]+\|[^|]+$/.test(line)),'Usa una línea por programa con el formato Firefox | 128.'],
  ];
  for(const [field,invalid,message] of errors){
    const id='error-'+field.name;
    let hint=document.getElementById(id);
    if(!hint) {
      hint=document.createElement('small');
      hint.className='negative';
      hint.id=id;
      field.after(hint);
      field.setAttribute('aria-describedby',id);
    }
    field.setCustomValidity(invalid?message:'');
    hint.textContent=field.validationMessage;
  }
}
assetForm.addEventListener('input',validateDraft);
assetForm.addEventListener('reset',()=>queueMicrotask(validateDraft));
