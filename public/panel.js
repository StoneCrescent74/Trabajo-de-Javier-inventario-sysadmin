const byId = id => document.getElementById(id);
const scope = byId('scope');
const criteria = byId('criteria');


function updatePanel() {
  const rooms = [...new Set(inventory.map(roomName))].sort();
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
  for (const a of inventory) {
    if (scope.value && roomName(a) !== scope.value) continue;
    const { status, reason } = evaluateAsset(a, rules);
    totals[status]++;
    const values = [a.nombre, roomName(a), status, reason];
    const row = byId('results').insertRow();
    values.forEach(value => appendCell(row, value));
    row.cells[2].className = status === 'Cumple' ? 'positive' : status === 'No cumple' ? 'negative' : 'warning';
  }
  tableControls(byId("results").closest("table"));
  byId('totals').textContent = Object.entries(totals).map(([label, count]) => label + ' · ' + count).join('     /     ');
  byId('save-report').disabled = false;
}

criteria.oninput = renderReport;
criteria.onsubmit = event => event.preventDefault();
byId('save-report').onclick = async () => {
  const params = new URLSearchParams({scope:scope.value,ram:byId('minimum').value,
    days:byId('days').value,program:byId('program').value.trim()});
  try { await downloadCSV('/api/exportaciones/preparacion?' + params); }
  catch (error) { byId('totals').textContent = error.message; }
};
byId('revision').onchange = refresh;
byId('clear').onclick = () => {
  showSection('equipos');
};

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
      restore.onclick = () => confirm('¿Restaurar este equipo?') && changeState(a.id, 'restaurar');
      item.append(a.nombre + ' · #' + a.id + ' ', restore);
      box.append(item);
    }
  } catch { box.textContent = 'No se pudo cargar el archivo.'; }
}

async function detail(id) {
  const a=inventory.find(item=>item.id===Number(id));
  if(!a) return;
  const dialog=byId('history');
  const profile=byId('profile');
  dialog.querySelector('h2').textContent=a.nombre+' · '+(a.codigo_inventario||'#'+id);
  dialog.querySelector('pre').textContent='';
  profile.replaceChildren(element('p',[a.estado,roomName(a),a.responsable||'Sin responsable'].join(' · '),'summary'));
  const label=element('a','Imprimir etiqueta QR');
  label.href='/etiquetas?ids='+a.id;
  label.target='_blank';
  label.rel='noopener';
  profile.append(label);
  const section=(title,content,open=false)=>{
    const part=element('details');
    part.open=open;
    const value=element('p',content);
    part.append(element('summary',title),value);
    profile.append(part);
    return value;
  };
  const date=value=>value?new Date(value).toLocaleString('es-ES'):'Sin registrar';
  section('Información general',[a.tipo,a.entorno,a.etiquetas,a.proveedor,a.notas,
    'Alta · '+date(a.creado_en),'Última modificación · '+date(a.modificado_en),
    'Verificación · '+revision(a)+' · '+date(a.verificado_en)].filter(Boolean).join('\n'),true);
  const size=value=>value==null?'Sin registrar':value+' GB';
  section('Hardware y red',[hardware(a),a.direccion_ip||'IP sin asignar','Serie · '+(a.serie||'—'),
    'Capacidad total · '+size(a.almacenamiento_total_gb),'Espacio libre · '+size(a.almacenamiento_libre_gb),
    'Tipo de almacenamiento · '+(a.almacenamiento_tipo||'Sin registrar'),
    'Virtualización · '+(a.virtualizacion||'Sin registrar')].join('\n'),true);
  section('Software',a.sistema_operativo+'\n'+(a.software||'Sin programas registrados'));
  const repairs=section('Mantenimiento','Cargando…');
  const licenses=section('Licencias y garantía','Cargando…');
  const historyText=section('Historial','Cargando…');
  dialog.showModal();
  adminRequest('/api/activos/'+a.id+'/historial').then(rows=>{
    historyText.textContent=rows.map(describeChange).join('\n\n')||'Sin cambios registrados.';
  }).catch(()=>historyText.textContent='No se pudo consultar el historial.');
  try {
    const data=await adminRequest(opsBase);
    repairs.textContent=data.intervenciones.filter(i=>i.activo_id===a.id).map(i=>[i.fecha,i.titulo,i.estado].join(' · ')).join('\n')||'Sin intervenciones.';
    const assigned=data.licencias.filter(l=>l.equipos.some(item=>item.id===a.id)).map(l=>l.nombre);
    const warranty=data.avisos.find(n=>n.tipo==='Garantía' && n.id===a.id);
    licenses.textContent=(assigned.join(', ')||'Sin licencias asignadas')+'\nGarantía · '+[warranty?.estado,warranty?.vencimiento].filter(Boolean).join(' · ');
  } catch { repairs.textContent=licenses.textContent='No se pudieron cargar las operaciones.'; }
}

// Keep the original row nodes and their event handlers when sorting and paging.
function tableControls(table) {
  const body=table.tBodies[0];
  const rows=[...body.rows].filter(row=>row.cells.length>1);
  let page=0;
  let sortIndex=-1;
  let direction=1;
  const size=body.id==='asset-rows'?Number(byId('asset-page-size').value):12;
  const bar=table.controls||element('div',null,'pager');
  table.controls=bar;
  bar.replaceChildren();
  table.before(bar);
  const total=element('span');
  bar.append(total);
  function paint() {
    rows.forEach((row,i)=>row.hidden=Math.floor(i/size)!==page);
    total.textContent=rows.length+' resultados'+(rows.length>size?' · Página '+(page+1)+' de '+Math.ceil(rows.length/size):'');
    if(bar.children.length>1){
      bar.children[1].disabled=page===0;
      bar.children[2].disabled=(page+1)*size>=rows.length;
    }
  }
  if(rows.length>size) for(const [label,step] of [['Anterior',-1],['Siguiente',1]]) {
    const button=createActionButton(label,'page');
    button.onclick=()=>{page+=step;paint();};
    bar.append(button);
  }
  const headers=[...table.tHead.rows[0].cells];
  headers.forEach((th,index)=>{
    const label=th.dataset.label||th.textContent;
    if(label==='Acciones') return;
    th.dataset.label=label;
    th.removeAttribute('aria-sort');
    const button=createActionButton(label,'sort');
    th.replaceChildren(button);
    button.onclick=()=>{
      direction=sortIndex===index?-direction:1;
      sortIndex=index;
      headers.forEach(h=>h.removeAttribute('aria-sort'));
      th.setAttribute('aria-sort',direction===1?'ascending':'descending');
      rows.sort((a,b)=>direction*a.cells[index].textContent.localeCompare(b.cells[index].textContent,'es',{numeric:true}));
      body.append(...rows);
      page=0;
      paint();
    };
  });
  paint();
}
