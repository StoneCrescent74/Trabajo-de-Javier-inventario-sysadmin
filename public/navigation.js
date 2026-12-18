const mobile=matchMedia('(max-width: 960px)');
const sidebar=byId('sidebar');
const menu=byId('menu');
const main=document.querySelector('main');
const header=document.querySelector('.top');
new ResizeObserver(()=>sidebar.style.setProperty('--header-height',header.offsetHeight+'px')).observe(header);
const advanced=byId('advanced');
advanced.onclick=()=>advanced.setAttribute('aria-expanded',String(advanced.getAttribute('aria-expanded')!=='true'));
function setMenu(open) {
  sidebar.hidden=!open;
  launcher.inert=mobile.matches && open;
  menu.setAttribute('aria-expanded',String(open));
  document.body.classList.toggle('expanded',open);
  main.inert=mobile.matches && open;
  if(mobile.matches && open) {
    if(!chatPanel.hidden) toggleChat(false);
    sidebar.querySelector('a').focus();
  }
}
menu.onclick=()=>setMenu(sidebar.hidden);
mobile.onchange=()=>setMenu(!mobile.matches);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && mobile.matches && !sidebar.hidden) {setMenu(false);menu.focus();}
});
setMenu(!mobile.matches);
function saveFilters(){
  const fields={...inventoryFilters(),estado:statusFilter.value,revision:byId('revision').value};
  const query=new URLSearchParams(Object.entries(fields).filter(([k,v])=>v && !(k==='estado' && v==='Todos')));
  history.replaceState(null,'','#equipos'+(query.size?'?'+query:''));
}
function applyFilters(params) {
  for(const input of search.querySelectorAll('input')) input.value=params[input.name]||'';
  advanced.setAttribute('aria-expanded',String([...search.querySelectorAll('input')].slice(2).some(input=>input.value)));
  statusFilter.value=params.estado||'Todos';
  if(!statusFilter.value) statusFilter.value='Todos';
  byId('revision').value=params.revision||'';
  panelFilter={};
  if(Object.hasOwn(chartNames,params.grupo)||Object.hasOwn(specialFilters,params.grupo))
    panelFilter={grupo:params.grupo,valor:params.valor||''};
  byId('applied').textContent=specialFilters[panelFilter.grupo] || (panelFilter.grupo ? chartNames[panelFilter.grupo]+' · '+panelFilter.valor:'');
  refresh();
}
const sections=['panel','equipos','ficha','ubicaciones','informe','operaciones','archivo','administracion'];
const aliases={importar:'ficha',informes:'equipos',trasladar:'ubicaciones',libres:'ubicaciones',
  licencias:'operaciones',certificados:'operaciones',garantias:'operaciones',avisos:'operaciones',costes:'operaciones'};
let routeVersion=0;
let readonlyDraft=false;
async function showSection(route,push=true) {
  const version=++routeVersion;
  const [key,query]=route.split('?');
  const params=Object.fromEntries(new URLSearchParams(query));
  let id=Object.hasOwn(aliases,key)?aliases[key]:key;
  if(!sections.includes(id) || (currentUser.rol==='Lector' && ((id==='ficha' && !readonlyDraft)||key==='trasladar')) ||
    (['archivo','administracion'].includes(id) && currentUser.rol!=='Administrador')) id='panel';
  if(push && location.hash!=='#'+route) history.pushState(null,'','#'+route);
  if(mobile.matches) setMenu(false);
  if(!chatPanel.hidden) toggleChat(false);
  for(const section of sections) byId(section).hidden=section!==id;
  for(const link of sidebar.querySelectorAll('a')){
    if(link.hash==='#'+(id==='panel'?id:['libres','trasladar'].includes(key)?'ubicaciones':key)) {
      link.setAttribute('aria-current','page');
      document.title=link.textContent+' | Inventario SysAdmin';
    } else link.removeAttribute('aria-current');
  }
  if(byId('history').open) byId('history').close();
  if(opsDialog.open) opsDialog.close();
  if(push) main.focus({preventScroll:true});
  if(push) window.scrollTo(0,0);
  if(id==='panel') {
    if(version>1) loadAssets();
    return loadDashboard();
  }
  if(id==='archivo') loadArchive();
  if(id==='administracion') loadMembers().catch(()=>adminFeedback.textContent='No se pudieron cargar los usuarios.');
  if(id==='ficha'){
    const importing=key==='importar';
    byId('bulk').hidden=!importing;
    byId('import').hidden=!importing;
    byId('import-link').hidden=importing || currentUser.rol==='Lector';
    if(importing) byId('bulk').open=true;
  }
  if(id==='ficha') byId('import').open=key==='importar' || !importReview.hidden;
  if(id==='equipos') {
    applyFilters(params);
    byId('reports').open=key==='informes';
    if(key==='informes') byId('specialized-report').focus();
    if(params.id && inventory.some(a=>a.id===Number(params.id))) detail(params.id);
  }
  if(id==='informe') renderReport();
  if(id==='ubicaciones') {
    byId('vacancies').hidden=key!=='libres';
    document.dispatchEvent(new CustomEvent('mostrar-ubicaciones',{detail:key}));
  }
  if(id==='operaciones') {
    opsView=key==='operaciones'?'intervenciones':key;
    opsParams=params;
    selectedMaintenanceAsset=params.activo_id||'';
    opsResults.replaceChildren();
    opsFilters.replaceChildren();
    if(await refreshOperations() && version===routeVersion && params.nueva && canEditInterventions() && opsData.activos.some(a=>!a.archivado)) interventionEditor();
  }
}
window.addEventListener('popstate',()=>{
  if(currentUser) showSection(location.hash.slice(1),false);
});
document.addEventListener('click',event=>{
  const link=event.target.closest('a[href^="#"]');
  if(!link||event.ctrlKey||event.metaKey||event.shiftKey||!currentUser) return;
  event.preventDefault();
  if(['#ficha','#importar'].includes(link.hash) && editingAssetId) resetAssetForm();
  showSection(link.hash.slice(1));
});
byId('global').onsubmit=event=>{
  event.preventDefault();
  if(currentUser) showSection('equipos?'+new URLSearchParams({identity:byId('global').querySelector('input').value}));
};
userReady.then(async()=>{
    document.dispatchEvent(new Event('mostrar-ficha'));
  await loadAssets();
  byId('startup').hidden=true;
  const saved=sessionStorage.getItem('permission-edit-draft');
  sessionStorage.removeItem('permission-edit-draft');
  if(saved){
    const draft=JSON.parse(saved);
    if(draft.user===currentUser.usuario_id && draft.org===currentUser.organizacion_id && inventory.some(a=>a.id===draft.id)){
      editingAssetId=draft.id;
      editingVersion=draft.version;
      for(const [name,value] of Object.entries(draft.data)){
        const field=assetForm.elements.namedItem(name);
        if(field) field.value=value;
      }
      readonlyDraft=currentUser.rol==='Lector';
      for(const fieldset of assetForm.querySelectorAll('fieldset')) fieldset.disabled=readonlyDraft;
      submitButton.disabled=readonlyDraft;
      submitButton.textContent='Guardar cambios';
      cancelEditButton.hidden=false;
      byId('role-notice').hidden=false;
      byId('role-notice').textContent=readonlyDraft?'Tu rol ha cambiado a Lector. El borrador se conserva durante esta sesión, pero ya no puedes guardarlo.':'Tus permisos han cambiado. Revisa el borrador antes de guardar.';
      return showSection('ficha',false);
    }
  }
  showSection(location.hash.slice(1),false);
}).catch(()=>byId('startup').textContent='No se pudo iniciar el inventario. Recarga la página.');

// Serialise submissions of the existing asynchronous form handlers.
for(const form of [memberForm,orgForm,locationEditor,moveForm]){
  const submit=form.onsubmit;
  form.onsubmit=async event=>{
    event.preventDefault();
    if(form.hasAttribute('aria-busy')) return;
    form.setAttribute('aria-busy','true');
    try { await submit(event); }
    finally { form.removeAttribute('aria-busy'); }
  };
}
