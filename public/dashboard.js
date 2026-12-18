function element(tag,text,style) {
  const node=document.createElement(tag);
  if(text!=null) node.textContent=text;
  if(style) node.className=style;
  return node;
}
function routeLink(label,route,params={},style='') {
  const link=element('a',label,style);
  const query=new URLSearchParams(params).toString();
  link.href='#'+route+(query?'?'+query:'');
  return link;
}
const chartNames={lugar:'Ubicación',sistema:'Sistema operativo',memoria:'Memoria RAM',tipo:'Tipo de equipo',entorno:'Entorno',operativo:'Estado operativo'};
const specialFilters={incompletos:'Fichas incompletas',sinResponsable:'Sin responsable',sinLugar:'Sin ubicación'};

function renderDashboard(d) {
  const root=byId('dashboard');
  root.replaceChildren();
  byId('today').textContent=new Intl.DateTimeFormat('es-ES',{dateStyle:'long',timeZone:'Europe/Madrid'}).format(new Date(d.today+'T12:00Z'));
  const quick=byId('quick-links');
  quick.replaceChildren();
  if(currentUser.rol!=='Lector') {
    quick.append(routeLink('Registrar equipo','ficha'),routeLink('Importar JSON','importar'));
    if(d.total) quick.append(routeLink('Nueva intervención','operaciones',{nueva:1}),routeLink('Trasladar equipos','trasladar'));
  }
  quick.append(routeLink('Comparar aulas','informe'));
  const download=element('button','Descargar CSV');
  download.onclick=async()=>{
    try { await downloadCSV('/api/exportaciones/inventario'); }
    catch(error) {byId('today').textContent=error.message;}
  };
  quick.append(download);
  const metrics=element('div',null,'metrics');
  const grid=element('div',null,'dash-grid');
  if(!d.total) root.append(element('p','Sin equipos en el inventario de esta organización.','surface'));
  root.append(metrics,grid);
  for(const [label,total,route,params,tone] of [
    ['Total de equipos',d.total,'equipos',{},'blue'],['Activos',d.active,'equipos',{estado:'Activo'},'green'],
    ['En mantenimiento',d.maintenance,'equipos',{estado:'En mantenimiento'},'amber'],
    ['Baja',d.retired,'equipos',{estado:'Baja'},'slate'],
    ['Por verificar',d.pending,'equipos',{revision:'Pendientes'},'purple'],
    ['Intervenciones abiertas',d.open,'operaciones',{seguimiento:'Abiertas'},'red']
  ]) {
    const link=routeLink(label,route,params,'surface '+tone);
    link.append(element('strong',total));
    metrics.append(link);
  }
  function block(title,style='') {
    const node=element('section',null,'surface '+style);
    node.append(element('h2',title));
    grid.append(node);
    return node;
  }
  function row(box,label,total,route,params,tone='') {
    const a=routeLink(label,route,params,'line '+tone);
    a.append(element('strong',total));
    box.append(a);
  }
  const alertBox=block('Atención prioritaria','alerts');
  const table=element('table');
  const header=table.createTHead().insertRow();
  for(const label of ['Vencimientos','Certificados','Licencias','Garantías']) header.append(element('th',label));
  const body=table.createTBody();
  for(const [estado,days,tone] of [['Caducado','< 0 días','red'],['Crítico','0–14 días','orange'],['Próximo','15–30 días','amber'],['Preventivo','31–90 días','blue']]) {
    const tr=body.insertRow();
    const label=element('th',estado,tone);
    label.append(element('small',days));
    tr.append(label);
    for(const tipo of ['Certificado','Licencia','Garantía']) {
      const n=d.notices[tipo]?.[estado]||0;
      const link=routeLink(n,'avisos',{tipo,estado},n?tone:'slate');
      link.setAttribute('aria-label',tipo+' · '+estado+' · '+n);
      tr.insertCell().append(link);
    }
  }
  const scroll=element('div',null,'table-scroll');
  scroll.append(table);
  alertBox.append(scroll,routeLink('Ver todos los vencimientos →','avisos'));
  const review=block('Revisión y soporte');
  row(review,'Urgentes abiertas',d.urgent,'operaciones',{seguimiento:'Abiertas',prioridad:'Urgente'},'red');
  row(review,'Prioridad alta · abiertas',d.high,'operaciones',{seguimiento:'Abiertas',prioridad:'Alta'},'orange');
  row(review,'Verificación caducada',d.expired,'equipos',{revision:'Revisar'},'amber');
  for(const [grupo,n] of [['incompletos',d.incomplete],['sinResponsable',d.noOwner],['sinLugar',d.noRoom]])
    row(review,specialFilters[grupo],n,'equipos',{grupo});
  const resources=block('Recursos y costes','resources');
  row(resources,'Puestos libres en planos',d.libres??'Sin plano','libres');
  row(resources,'Plazas asignadas',d.assigned,'licencias',{plazas:'asignadas'});
  row(resources,'Plazas libres con límite',d.available,'licencias',{plazas:'disponibles'});
  row(resources,'Mantenimiento real acumulado',d.coste==null?'Sin datos':d.coste.replace('.',',')+' €','operaciones');
  const recent=block('Actividad reciente','recent');
  const actions={alta:'Alta',alta_importacion_json:'Alta JSON',cambio:'Modificación',traslado:'Traslado',verificacion:'Verificación',
    importacion_json:'Actualización JSON',restauracion:'Restauración'};
  if(!d.events.length) recent.append(element('p','Sin actividad registrada.'));
  for(const e of d.events) {
    const action=Object.hasOwn(actions,e.accion)?actions[e.accion]:e.accion||'Cambio';
    const entity={equipos:'Equipo',intervenciones:'Intervención',licencias:'Licencia',certificados:'Certificado'}[e.entidad];
    const link=routeLink(entity+' · '+action+' · '+(e.nombre||e.entidad),e.equipo?'equipos':e.entidad==='intervenciones'?'operaciones':e.entidad,e.equipo?{id:e.equipo}:{},'line');
    link.append(element('small',e.fecha?new Date(e.fecha).toLocaleString('es-ES',{timeZone:'Europe/Madrid',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'Sin fecha'));
    recent.append(link);
  }
  for(const [grupo,title] of Object.entries(chartNames)) {
    const chart=block(title,'chart');
    if(!d.total) chart.append(element('small','Sin equipos'));
    const bars=element('div');
    for(const [valor,n] of d.groups[grupo]) {
      const a=routeLink('', 'equipos',{grupo,valor});
      const meter=element('meter');
      meter.max=d.total;
      meter.value=n;
      meter.setAttribute('aria-label',valor+' · '+n+' de '+d.total);
      a.append(element('span',valor),meter,element('strong',n));
      bars.append(a);
    }
    chart.append(bars);
  }
}
let panelRequest=0;
async function loadDashboard() {
  const seq=++panelRequest;
  byId('dashboard').textContent='Cargando indicadores…';
  try {
    const data=await adminRequest('/api/panel');
    if(seq===panelRequest) renderDashboard(data);
  } catch {
    byId('dashboard').textContent='No se pudo cargar el panel. Recarga la página o inicia sesión de nuevo.';
  }
}
