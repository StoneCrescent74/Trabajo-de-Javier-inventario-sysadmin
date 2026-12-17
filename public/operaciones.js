const opsBase = '/api/operaciones';
const opsFeedback = document.querySelector('#operations-feedback');
const opsFilters = document.querySelector('#operations-filters');
const opsResults = document.querySelector('#operations-results');
const opsDialog = document.querySelector('#operations-dialog');
const opsDialogBody = document.querySelector('#operations-dialog-body');
const opsStates = ['Pendiente','En curso','En espera','Resuelta','Cancelada'];
const opsPriorities = ['Baja','Media','Alta','Urgente'];
const opsExpiry = ['Caducado','Crítico','Próximo','Preventivo','Vigente','Sin caducidad','Fecha desconocida'];
let opsData;
let opsParams={};
let opsView = 'intervenciones';
let selectedMaintenanceAsset = '';

function opsButton(label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.onclick = action;
  return button;
}

function opsField(label, key, initial, options = {}) {
  const wrapper = document.createElement('label');
  const input = options.values ? document.createElement('select') : document.createElement(options.multiline ? 'textarea' : 'input');
  if (options.values) {
    for (const value of options.values) {
      const [id,label] = Array.isArray(value) ? value : [value,value];
      input.add(new Option(label,id));
    }
  } else if (!options.multiline) input.type = options.type || 'text';
  if (options.max) input.maxLength = options.max;
  if (options.money) {
    input.inputMode = 'decimal';
    input.placeholder = 'Desconocido si está vacío';
    input.pattern = '[0-9]{1,10}([.,][0-9]{1,2})?';
  }
  input.name = key;
  input.required = Boolean(options.required);
  if (options.type==='checkbox') input.checked = Boolean(initial);
  else input.value = initial ?? '';
  wrapper.append(label,input);
  return wrapper;
}

function opsTable(headers, rows) {
  const wrapper = document.createElement('div');
  wrapper.className = 'table-scroll';
  const table = document.createElement('table');
  for (const label of headers) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    if (!table.tHead) table.createTHead().insertRow();
    table.tHead.rows[0].append(th);
  }
  const body = table.createTBody();
  for (const cells of rows) {
    const row = body.insertRow();
    for (const cell of cells) {
      const node = row.insertCell();
      node.dataset.column=headers[node.cellIndex];
      if (cell instanceof Node) node.append(cell);
      else node.textContent = cell ?? '—';
    }
  }
  if (!rows.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = headers.length;
    cell.textContent = 'Sin registros para esta consulta.';
  }
  for (const cell of body.querySelectorAll('td')) {
    if(cell.childElementCount) continue;
    if(cell.dataset.column==='Resultado' && ['Inválida','Ambigua','Duplicada'].includes(cell.textContent)) cell.className='negative';
    if(cell.dataset.column==='Resultado' && cell.textContent==='Válida') cell.className='positive';
    if(['Urgente','Alta','Caducado'].includes(cell.textContent)) cell.className='negative';
    if(['Pendiente','En espera','En curso'].includes(cell.textContent)) cell.className='warning';
    if(cell.textContent==='Resuelta') cell.className='positive';
  }
  wrapper.append(table);
  tableControls(table);
  return wrapper;
}

const opsMoney = amount => amount == null ? 'Desconocido' : amount + ' €';
function canManageOperations() { return currentUser?.rol === 'Administrador'; }
function canEditInterventions() { return currentUser && currentUser.rol !== 'Lector'; }

function assetOptions(allowEmpty = false, includeArchived = false) {
  return [...(allowEmpty ? [['','Ninguno']] : []),
    ...opsData.activos.filter(a=>includeArchived || !a.archivado).map(a=>[a.id,a.nombre+(a.archivado ? ' · Archivado' : '')])];
}
function memberOptions(technical = false, include = null) {
  return [['','Sin asignar'],...opsData.miembros.filter(m=>!technical || m.rol!=='Lector' || m.id===include)
    .map(m=>[m.id,m.email])];
}

function opsHistory(entity,id,label) {
  openOpsDialog('Historial de ' + label);
  adminRequest(opsBase+'/historial/'+entity+'/'+id).then(events=>{
    const rows = events.map(event=>{
      const changes = document.createElement('div');
      for (const [key,value] of Object.entries(event.despues)) {
        if (['id','organizacion_id','asignada_en'].includes(key) || event.antes?.[key]===value) continue;
        const line = document.createElement('div');
        const pretty = v => typeof v === 'boolean' ? (v ? 'Sí' : 'No') : (v ?? 'Desconocido');
        line.textContent = key.replaceAll('_',' ') + ' · ' + pretty(event.antes?.[key]) + ' → ' + pretty(value);
        changes.append(line);
      }
      return [new Date(event.fecha).toLocaleString('es-ES',{timeZone:'Europe/Madrid'}),event.autor || 'Desconocido',event.accion,changes];
    });
    opsDialogBody.replaceChildren(opsTable(['Fecha (Madrid)','Autor','Acción','Cambios registrados'],rows));
  }).catch(error=>{opsDialogBody.textContent=error.message;});
}
function openOpsDialog(title) {
  document.querySelector('#operations-dialog-title').textContent = title;
  opsDialogBody.replaceChildren();
  if (!opsDialog.open) opsDialog.showModal();
}
function editOps(title,url,method,fields,buttons = []) {
  openOpsDialog(title);
  const form = document.createElement('form');
  form.className = 'details-grid';
  form.append(...fields);
  for (const action of [{title:'Guardar',url,method},...buttons]) {
    const save = document.createElement('button');
    save.type = 'submit';
    save.textContent = action.title;
    save.dataset.url = action.url;
    save.dataset.method = action.method;
    form.append(save);
  }
  const feedback = document.createElement('p');
  feedback.setAttribute('role','status');
  form.onsubmit = async event=>{
    event.preventDefault();
    const controls = [...form.elements].filter(input=>input.name);
    const data = Object.fromEntries(controls.map(input=>[input.name,input.type==='checkbox' ? input.checked : input.value]));
    const allButtons = form.querySelectorAll('button');
    allButtons.forEach(button=>{button.disabled=true;});
    try {
      await adminRequest(event.submitter.dataset.url,event.submitter.dataset.method,data);
      opsDialog.close();
      await loadAssets();
      if (await refreshOperations(false)) opsFeedback.textContent = 'Cambios guardados.';
    } catch (error) { feedback.textContent = error.message; }
    finally { allButtons.forEach(button=>{button.disabled=false;}); }
  };
  opsDialogBody.append(form,feedback);
  return form;
}

function moneyFields(row) {
  return [opsField('Coste estimado (€)','coste_estimado',row.coste_estimado,{money:true}),
    opsField('Coste real (€)','coste_real',row.coste_real,{money:true})];
}

function interventionEditor(row={}) {
  editOps(row.id ? 'Editar intervención' : 'Nueva intervención',opsBase+'/intervenciones'+(row.id ? '/'+row.id : ''),
    row.id ? 'PUT' : 'POST',[
      opsField('Activo','activo_id',row.activo_id || selectedMaintenanceAsset,{values:assetOptions(false,Boolean(row.id)),required:true}),
      opsField('Título','titulo',row.titulo,{max:160,required:true}),
      opsField('Descripción o reparación realizada','descripcion',row.descripcion,{max:4000,multiline:true}),
      opsField('Estado','estado',row.estado || 'Pendiente',{values:opsStates}),
      opsField('Tipo','clase',row.clase || 'Avería',{values:['Avería','Preventiva','Mejora']}),
      opsField('Prioridad','prioridad',row.prioridad || 'Media',{values:opsPriorities}),
      opsField('Técnico responsable','tecnico_id',row.tecnico_id,{values:memberOptions(true,row.tecnico_id)}),
      opsField('Fecha','fecha',row.fecha || opsData.hoy,{type:'date',required:true}),
      opsField('Mantiene el equipo fuera de servicio','fuera_servicio',row.fuera_servicio,{type:'checkbox'}),
      ...moneyFields(row),
    ]).elements.activo_id.disabled=Boolean(row.id);
}

function licenseEditor(row={}) {
  const form = editOps(row.id ? 'Editar licencia' : 'Registrar licencia adquirida',opsBase+'/licencias'+(row.id ? '/'+row.id : ''),
    row.id ? 'PUT' : 'POST',[
      opsField('Producto','nombre',row.nombre,{max:160,required:true}),
      opsField('Tipo de licencia','tipo',row.tipo || 'Perpetua',{values:['Perpetua','Suscripción','Otra']}),
      opsField('Plazas adquiridas (vacío para ilimitada)','plazas',row.plazas),
      opsField('Responsable','responsable_id',row.responsable_id,{values:memberOptions()}),
      opsField('Próxima renovación','vencimiento',row.vencimiento,{type:'date'}),
      opsField('Sin caducidad','sin_caducidad',row.sin_caducidad ?? true,{type:'checkbox'}),
      opsField('Periodicidad','periodicidad',row.periodicidad || 'Único',{values:['Único','Mensual','Anual']}),
      ...moneyFields(row),
    ]);
  form.elements.plazas.inputMode='numeric';
  form.elements.plazas.pattern='[0-9]{1,9}';
  function sync() {
    if (form.elements.tipo.value==='Perpetua') {
      form.elements.sin_caducidad.checked=true;
      form.elements.periodicidad.value='Único';
    }
    if (form.elements.tipo.value==='Suscripción' && form.elements.periodicidad.value==='Único') form.elements.periodicidad.value='Mensual';
    if (form.elements.sin_caducidad.checked) form.elements.vencimiento.value='';
    form.elements.vencimiento.disabled=form.elements.sin_caducidad.checked;
  }
  form.elements.tipo.onchange=()=>{
    if (form.elements.tipo.value!=='Perpetua') form.elements.sin_caducidad.checked=false;
    sync();
  };
  form.elements.sin_caducidad.onchange=sync;
  sync();
}
function certificateEditor(row={}) {
  editOps(row.id ? 'Editar certificado' : 'Registrar certificado manual',opsBase+'/certificados'+(row.id ? '/'+row.id : ''),
    row.id ? 'PUT' : 'POST',[
      opsField('Identificación','nombre',row.nombre,{max:160,required:true}),
      opsField('Servicio','servicio',row.servicio,{max:160}),opsField('Dominio','dominio',row.dominio,{max:253}),
      opsField('Activo asociado','activo_id',row.activo_id,{values:assetOptions(true,true)}),
      opsField('Vencimiento','vencimiento',row.vencimiento,{type:'date'}),
    ]);
}
function renewalEditor(entity,row) {
  editOps('Registrar renovación',opsBase+'/'+entity+'/'+row.id+'/renovaciones','POST',
    [opsField('Nueva fecha de vencimiento','vencimiento',null,{type:'date',required:true})]);
}
function warrantyEditor(row) {
  const url = opsBase+'/garantias/'+row.id;
  const form = editOps('Garantía de ' + row.nombre,url,'PUT',[
    opsField('Fin de garantía','vencimiento',row.fin_garantia,{type:'date'}),
    opsField('Sin caducidad','sin_caducidad',row.garantia_sin_caducidad,{type:'checkbox'}),
  ],[{title:'Registrar renovación',url:url+'/renovaciones',method:'POST'}]);
  form.elements.sin_caducidad.onchange=()=>{
    if (form.elements.sin_caducidad.checked) form.elements.vencimiento.value='';
  };
}

function rowActions(...buttons) {
  const box = document.createElement('div');
  box.className='toolbar';
  box.append(...buttons);
  return box;
}

function renderInterventions() {
  const filters = document.createElement('form');
  filters.className = 'details-grid';
  const initialAsset = selectedMaintenanceAsset;
  filters.append(
    opsField('Seguimiento','seguimiento','',{values:[['','Todas'],'Abiertas','Cerradas']}),
    opsField('Activo','activo_id',initialAsset,{values:[['','Todos'],...assetOptions(false,true)]}),
    opsField('Técnico','tecnico_id','',{values:[['','Todos'],...memberOptions().slice(1)]}),
    opsField('Prioridad','prioridad','',{values:[['','Todas'],...opsPriorities]}),
    opsField('Desde','desde','',{type:'date'}),opsField('Hasta','hasta','',{type:'date'}),
    opsField('Averías recurrentes','recurrentes',false,{type:'checkbox'}),
  );
  filters.onsubmit=event=>event.preventDefault();
  opsFilters.append(filters);
  function paint() {
    const f = filters.elements;
    selectedMaintenanceAsset = f.activo_id.value;
    const criteria=Object.fromEntries(new FormData(filters));
    const records=opsData.intervenciones.filter(row=>workMatches(row,criteria,opsData.activos));
    const rows = records.map(row=>[
      row.fecha,row.activo,row.titulo,row.clase,row.estado,row.prioridad,row.tecnico || 'Sin asignar',
      opsMoney(row.coste_estimado),opsMoney(row.coste_real),rowActions(
        opsButton('Historial',()=>opsHistory('intervenciones',row.id,row.titulo)),
        ...(canEditInterventions() ? [opsButton('Editar',()=>interventionEditor(row))] : [])),
    ]);
    const selected = opsData.activos.find(a=>String(a.id)===f.activo_id.value);
    const summary = document.createElement('p');
    summary.textContent = selected ? 'Coste acumulado estimado ' + opsMoney(selected.mantenimiento_estimado) +
      ' · Real ' + opsMoney(selected.mantenimiento_real) + ' · Averías registradas ' + selected.averias : records.length + ' intervenciones';
    if(!selected) {
      const known=records.filter(row=>row.coste_real!=null);
      const cents=known.reduce((sum,row)=>sum+BigInt(row.coste_real.replace('.','')),0n);
      const total=known.length ? (cents/100n)+','+String(cents%100n).padStart(2,'0')+' €' : 'Sin datos';
      summary.textContent='Coste real registrado · '+total+' · '+(records.length-known.length)+' sin importe';
    }
    opsResults.replaceChildren(summary,opsTable(['Fecha','Equipo','Intervención','Tipo','Estado','Prioridad','Técnico',
      'Estimado','Real','Acciones'],rows));
    if (canEditInterventions() && opsData.activos.some(a=>!a.archivado)) opsResults.prepend(opsButton('Nueva intervención',()=>interventionEditor()));
  }
  bindOpsFilters(filters,paint);
  paint();
}

function assignmentEditor(license) {
  const existing = new Set(license.equipos.map(a=>String(a.id)));
  const available = assetOptions().filter(([key])=>!existing.has(String(key)));
  if (!available.length) { opsFeedback.textContent='No hay otros activos disponibles para asociar.'; return; }
  editOps('Asignar ' + license.nombre,opsBase+'/licencias/'+license.id+'/asignaciones','POST',
    [opsField('Equipo','activo_id',available[0][0],{values:available,required:true})]);
}
async function releaseLicense(license,asset) {
  if (!window.confirm('¿Liberar la plaza asignada a «' + asset.nombre + '»?')) return;
  try {
    await adminRequest(opsBase+'/licencias/'+license.id+'/liberaciones','POST',{activo_id:asset.id});
    await refreshOperations(false);
  } catch (error) { opsFeedback.textContent=error.message; }
}
function bindOpsFilters(filters,paint) {
  for(const field of filters.elements) {
    if(!Object.hasOwn(opsParams,field.name)) continue;
    if(field.type==='checkbox') field.checked=Boolean(opsParams[field.name]);
    else field.value=opsParams[field.name];
  }
  const route=opsView==='intervenciones'?'operaciones':opsView;
  filters.append(opsButton('Limpiar filtros',()=>showSection(route)));
  filters.oninput=()=>{
    opsParams=Object.fromEntries(new FormData(filters));
    history.replaceState(null,'','#'+route+'?'+new URLSearchParams(opsParams));
    paint();
  };
}

function renderLicenses() {
  const filters=element('form');
  filters.append(opsField('Plazas','plazas','',{values:[['','Todas'],['disponibles','Libres con límite'],['asignadas','Asignadas']]}));
  opsFilters.append(filters);
  bindOpsFilters(filters,renderOperations);
  if (canManageOperations()) opsResults.append(opsButton('Registrar licencia',()=>licenseEditor()));
  opsResults.append(opsTable(['Producto','Tipo','Compradas','Asignadas','Disponibles','Responsable','Próxima renovación','Equipos asociados','Acciones'],
    opsData.licencias.filter(row=>seatMatches(row,opsParams)).map(row=>{
      const associated = document.createElement('div');
      for (const asset of row.equipos) {
        const line = document.createElement('p');
        line.textContent=asset.nombre + (asset.archivado ? ' · Archivado' : '');
        if (canManageOperations()) line.append(' ',opsButton('Liberar',()=>releaseLicense(row,asset)));
        associated.append(line);
      }
      if (!row.equipos.length) associated.textContent='Sin asignaciones';
      const actions=[opsButton('Historial',()=>opsHistory('licencias',row.id,row.nombre))];
      if (canManageOperations()) {
        actions.push(opsButton('Editar',()=>licenseEditor(row)));
        if(row.disponibles!==0 && opsData.activos.some(a=>!a.archivado && !row.equipos.some(r=>r.id===a.id)))
          actions.push(opsButton('Asignar equipo',()=>assignmentEditor(row)));
        if (row.tipo!=='Perpetua') actions.push(opsButton('Renovar',()=>renewalEditor('licencias',row)));
      }
      return [row.nombre,row.tipo,row.plazas ?? 'Ilimitadas',row.asignadas,row.disponibles ?? 'Sin límite',
        row.responsable || 'Sin asignar',row.sin_caducidad ? 'Sin caducidad' : row.vencimiento || 'Fecha desconocida',
        associated,rowActions(...actions)];
    })));
}
function renderCertificates() {
  if (canManageOperations()) opsResults.append(opsButton('Registrar certificado',()=>certificateEditor()));
  opsResults.append(opsTable(['Certificado','Servicio','Dominio','Activo','Vencimiento','Acciones'],
    opsData.certificados.map(row=>[row.nombre,row.servicio,row.dominio,row.activo,row.vencimiento || 'Fecha desconocida',
      rowActions(opsButton('Historial',()=>opsHistory('certificados',row.id,row.nombre)),
        ...(canManageOperations() ? [opsButton('Editar',()=>certificateEditor(row)),opsButton('Renovar',()=>renewalEditor('certificados',row))] : []))])));
}
function renderWarranties() {
  opsResults.append(opsTable(['Activo','Compra','Fin de garantía','Acciones'],
    opsData.activos.filter(a=>!a.archivado).map(row=>[row.nombre,row.fecha_compra,row.garantia_sin_caducidad ? 'Sin caducidad' : row.fin_garantia || 'Fecha desconocida',
      rowActions(opsButton('Historial',()=>opsHistory('garantias',row.id,row.nombre)),
        ...(canManageOperations() ? [opsButton('Gestionar',()=>warrantyEditor(row))] : []))])));
}
function renderNotices() {
  const filters = document.createElement('form');
  filters.className='details-grid';
  filters.append(opsField('Tipo','tipo','',{values:[['','Todos'],'Licencia','Certificado','Garantía']}),
    opsField('Caducidad','estado','',{values:[['','Todas'],...opsExpiry]}));
  filters.onsubmit=event=>event.preventDefault();
  opsFilters.append(filters);
  function paint() {
    const criteria=Object.fromEntries(new FormData(filters));
    const notices=opsData.avisos.filter(row=>noticeMatches(row,criteria));
    const date=document.createElement('p');
    date.textContent='Fecha de referencia · '+opsData.hoy+' (Europe/Madrid)';
    opsResults.replaceChildren(date,opsTable(['Tipo','Elemento','Vencimiento','Días restantes','Estado'],notices.map(row=>{
      const status=document.createElement('span');
      status.className=['Caducado','Crítico'].includes(row.estado) ? 'negative' :
        ['Próximo','Preventivo','Fecha desconocida'].includes(row.estado) ? 'warning' : 'positive';
      status.textContent=row.estado;
      return [row.tipo,row.nombre,row.vencimiento,row.dias,status];
    })));
  }
  bindOpsFilters(filters,paint);
  paint();
}
function acquisitionEditor(row) {
  editOps('Coste de adquisición de ' + row.nombre,opsBase+'/adquisiciones/'+row.id,'PUT',
    moneyFields({coste_estimado:row.adquisicion_estimada,coste_real:row.adquisicion_real}));
}

function renderCosts() {
  function title(label) {
    const heading=document.createElement('h3');
    heading.textContent=label;
    return heading;
  }
  const amount = (cost,unknown) => opsMoney(cost) + (unknown ? ' · ' + unknown + ' sin importe' : '');
  const totals=opsData.costes_licencias;
  const labels=[['Único','unico'],['Equivalente mensual','mensual'],['Equivalente anual','anual']];
  const note=document.createElement('p');
  note.textContent='Los pagos únicos se muestran por separado. Los equivalentes recurrentes se calculan por licencia y se reparten según sus plazas asignadas en cada ubicación. Si no tiene asignaciones, su coste queda en Sin asignar.';
  opsResults.append(title('Adquisición y mantenimiento por activo'),
    opsTable(['Activo','Adquisición estimada','Adquisición real','Mantenimiento estimado','Mantenimiento real','Acciones'],
      opsData.activos.map(a=>[a.nombre,opsMoney(a.adquisicion_estimada),opsMoney(a.adquisicion_real),
        amount(a.mantenimiento_estimado,a.estimados_desconocidos),amount(a.mantenimiento_real,a.reales_desconocidos),
        canManageOperations() ? opsButton('Editar adquisición',()=>acquisitionEditor(a)) : '—'])),
    title('Costes de licencias'),note,opsTable(['Periodicidad','Estimado','Real'],labels.map(([label,period])=>
      [label,...['estimado','real'].map(kind=>{
        const item=totals[kind+'_'+period];
        return amount(item.importe,item.desconocidos);
      })])),
    title('Distribución por licencia y ubicación'),
    opsTable(['Licencia','Ubicación','Plazas asignadas','Único estimado / real','Mensual estimado / real','Anual estimado / real'],
      opsData.licencias.flatMap(l=>l.costes.distribucion.map(g=>[l.nombre,g.ubicacion,g.plazas,
        ...labels.map(([,period])=>opsMoney(g['estimado_'+period])+' / '+opsMoney(g['real_'+period]))]))));
}

const opsViews = {intervenciones:renderInterventions,licencias:renderLicenses,certificados:renderCertificates,
  garantias:renderWarranties,avisos:renderNotices,costes:renderCosts};
function renderOperations() {
  if (!opsData) return;
  for (const button of document.querySelectorAll('#operations-tabs button')) {
    button.setAttribute('aria-pressed',String(button.dataset.view===opsView));
  }
  opsFilters.replaceChildren();
  opsResults.replaceChildren();
  opsViews[opsView]();
  if(opsView==='avisos') addFormats(opsFilters,'caducidades',()=>opsParams,opsFeedback);
  if(opsView!=='costes') opsFilters.append(opsButton('Descargar CSV',async()=>{
    const report=({intervenciones:'mantenimiento',avisos:'caducidades'})[opsView]||opsView;
    try { await downloadCSV('/api/exportaciones/'+report+'?'+new URLSearchParams(opsParams)); }
    catch(error) {opsFeedback.textContent=error.message;}
  }));
}
async function refreshOperations(announce=true) {
  try {
    if (announce) opsFeedback.textContent='Cargando mantenimiento…';
    await userReady;
    opsData=await adminRequest(opsBase);
    renderOperations();
    opsFeedback.textContent='';
    return true;
  } catch (error) {
    opsFeedback.textContent=error.message;
    return false;
  }
}
function openMaintenance(assetId) {
  showSection('operaciones?activo_id='+assetId);
}
for (const button of document.querySelectorAll('#operations-tabs button')) {
  button.onclick=()=>showSection(button.dataset.view==='intervenciones'?'operaciones':button.dataset.view);
}
