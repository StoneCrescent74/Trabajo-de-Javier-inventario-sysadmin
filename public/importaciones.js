const importInput = document.querySelector('#json-file');
const importReview = document.querySelector('#import-review');
const importTarget = document.querySelector('#import-target');
const importMatch = document.querySelector('#import-match');
const importTable = document.querySelector('#import-differences');
const importRows = document.querySelector('#import-rows');
const importConfirm = document.querySelector('#import-confirm');
const importLabels = {nombre:'Nombre',tipo:'Tipo de equipo',marca:'Marca',modelo:'Modelo',serie:'Número de serie',
  procesador:'Procesador',ram_gb:'RAM (GB)',gpu:'GPU',almacenamiento:'Descripción del almacenamiento',
  almacenamiento_total_gb:'Capacidad total (GB)',almacenamiento_libre_gb:'Espacio libre (GB)',
  almacenamiento_tipo:'Tipo de almacenamiento',virtualizacion:'Virtualización',
  sistema_operativo:'Sistema operativo',direccion_ip:'Dirección IP',software:'Software instalado'};
let importFile = null;
let importToken = null;
let importCreateToken = null;
let importSequence = 0;

function clearImport() {
  importSequence++;
  importFile=null;
  importToken=null;
  importCreateToken=null;
  importInput.value='';
  importReview.hidden=true;
  importRows.replaceChildren();
  assetForm.hidden=false;
}

async function previewImport(target) {
  if (!importFile) return;
  const sequence=++importSequence;
  importToken=null;
  importCreateToken=null;
  importConfirm.disabled=true;
  importTable.hidden=true;
  setFormMessage('Validando archivo…');
  try {
    const suffix=target ? '?activo=' + encodeURIComponent(target) : '';
    const response=await fetch('/api/importaciones/equipo/previsualizar'+suffix,{method:'POST',
      headers:{'content-type':'application/octet-stream'},body:importFile});
    if (response.redirected) throw new Error('Inicia sesión de nuevo.');
    const data=await response.json();
    if (!response.ok) throw new Error(data.error);
    if (sequence!==importSequence) return;
    resetAssetForm();
    importReview.hidden=false;
    const matches=data.coincidencias;
    const ids=new Set(matches.map(a=>a.id));
    const sorted=[...inventory].sort((a,b)=>Number(ids.has(b.id))-Number(ids.has(a.id)));
    importTarget.replaceChildren(new Option('Seleccionar un equipo',''),
      ...sorted.map(asset=>new Option(asset.nombre+' · #'+asset.id,asset.id)));
    importTarget.value=data.activo?.id || '';
    assetForm.hidden=Boolean(data.activo || matches.length);
    if (!assetForm.hidden) {
      importCreateToken=data.alta;
      for (const [field,value] of Object.entries(data.borrador)) assetForm.elements.namedItem(field).value=value;
      setFormMessage('Borrador importado. Comprueba los campos y pulsa Añadir equipo, o selecciona una ficha existente.');
      importMatch.textContent='Alta nueva · Sin coincidencias por serie fiable o código de inventario.';
      return;
    }
    const archived=matches.filter(item=>item.archivado).map(item=>item.nombre);
    if (!data.activo) {
      importMatch.textContent=matches.length>1 ? 'Coincidencia ambigua. Selecciona la ficha que corresponda.' : 'La coincidencia está archivada.';
      if (archived.length) importMatch.append(' Archivados · '+archived.join(', ')+'.');
      return;
    }
    importMatch.textContent='Actualización de «'+data.activo.nombre+'». Selecciona los cambios que quieres aplicar.';
    importRows.replaceChildren();
    for (const item of data.diferencias) {
      const row=importRows.insertRow();
      for (const value of [importLabels[item.campo],item.anterior ?? 'Desconocido',item.nuevo ?? 'Desconocido',item.estado]) appendCell(row,value);
      row.cells[3].className=item.estado==='Nuevo' ? 'positive' : item.estado==='Modificado' ? 'warning' : '';
      const check=document.createElement('input');
      check.type='checkbox';
      check.value=item.campo;
      check.setAttribute('aria-label','Aplicar '+importLabels[item.campo]);
      check.disabled=!['Nuevo','Modificado'].includes(item.estado);
      row.insertCell().append(check);
    }
    importToken=data.token;
    importTable.hidden=false;
    importConfirm.disabled=false;
  } catch(error) {
    if (sequence!==importSequence) return;
    assetForm.hidden=false;
    setFormMessage(error.message || 'No se pudo validar el JSON.');
  }
}
importInput.onchange=()=>{
  const file=importInput.files[0];
  if (!file) return;
  clearImport();
  if (file.size>100000) {
    setFormMessage('El archivo supera el límite de 100 KB.');
    return;
  }
  importFile=file;
  previewImport();
};
document.querySelector('#import-recheck').onclick=()=>{
  if (!importTarget.value) { setFormMessage('Selecciona el equipo existente que quieres revisar.'); return; }
  previewImport(importTarget.value);
};
importTarget.onchange=()=>{
  importToken=null;
  importTable.hidden=true;
};
document.querySelector('#import-discard').onclick=()=>{clearImport();resetAssetForm();};
importConfirm.onclick=async()=>{
  if (!importToken) return;
  importConfirm.disabled=true;
  try {
    const selected=[...importRows.querySelectorAll('input:checked')].map(input=>input.value);
    const result=await adminRequest('/api/importaciones/equipo/confirmar','POST',{token:importToken,campos:selected});
    if (result.cambios) {
      clearImport();
      await loadAssets();
      showSection('equipos');
      listFeedback.textContent='Actualización registrada en el historial.';
    } else setFormMessage('No hay cambios efectivos. La ficha y su historial se conservan.');
  } catch(error) {
    setFormMessage(error.message);
    if (error.message.includes('previsualizar') || error.message.includes('caducado')) {
      importToken=null;
      importTable.hidden=true;
    }
  } finally { importConfirm.disabled=!importToken; }
};
document.querySelector('.tabs a[href="#ficha"]').addEventListener('click',clearImport);
