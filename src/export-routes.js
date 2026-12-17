const filterAssets = require('../public/asset-filters');
const {workMatches,noticeMatches,seatMatches}=require('../public/operation-filters');
const {roomName,missingFields} = filterAssets;
const {revision,evaluateAsset} = require('../public/preparacion');
const {assetStatuses} = require('./asset-validation');
const {loadOperations} = require('./operations-routes');
const {fail,todayMadrid} = require('./operations-values');
const {sendCSV,decimal} = require('./csv');

const identityColumns = [['id','ID del equipo'],['nombre','Equipo'],['codigo_inventario','Código de inventario']];
const hardwareColumns = [['tipo','Tipo de equipo'],['marca','Marca'],['modelo','Modelo'],['serie','Número de serie'],
  ['procesador','Procesador'],['ram_gb','RAM (GB)'],['gpu','GPU'],['almacenamiento','Descripción del almacenamiento'],
  ['almacenamiento_total_gb','Capacidad total (GB)'],['almacenamiento_libre_gb','Espacio libre (GB)'],
  ['almacenamiento_tipo','Tipo de almacenamiento'],['virtualizacion','Virtualización']];
const locationColumns = [['pais','País'],['region','Región'],['localidad','Localidad'],
  ['edificio','Edificio'],['planta','Planta'],['espacio','Aula o sala']];
const inventoryColumns = [...identityColumns,['direccion_ip','Dirección IP'],['sistema_operativo','Sistema operativo'],
  ['estado','Estado operativo'],...hardwareColumns,...locationColumns,['software','Software instalado'],
  ['responsable','Responsable'],['entorno','Entorno'],['etiquetas','Etiquetas'],['proveedor','Proveedor'],
  ['fecha_compra','Fecha de compra'],['fin_garantia','Fin de garantía'],['verificado_en','Última verificación']];
const filterKeys = ['grupo','valor','identity','location','hardware','ram','storage','serial','code','os','software'];

function readFilters(query) {
  const state=query.estado || 'Todos';
  const review=query.revision || '';
  if (![...assetStatuses,'Todos'].includes(state) || !['','Pendientes','Sin verificar','Revisar','Vigente'].includes(review))
    fail(400,'Filtro inválido.');
  const fields={};
  for (const key of filterKeys) {
    if (query[key]===undefined) continue;
    if (typeof query[key]!=='string' || query[key].length>(key==='valor'?750:120) || (key==='ram' && !/^\d{0,7}$/.test(query[key])))
      fail(400,'Filtro inválido.');
    fields[key]=query[key];
  }
  return { state,review,fields };
}
const project = (columns,rows)=>[columns.map(([,label])=>label),...rows.map(row=>columns.map(([key])=>row[key]))];

function filteredAssets(assets,query){
      const {state,review,fields}=readFilters(query);
      return filterAssets(assets,state,fields).filter(a=>!review ||
        (review==='Pendientes' ? revision(a)!=='Vigente' : revision(a)===review));
}

function inventoryRows(kind, assets, query) {
  switch (kind) {
    case 'inventario': return project(inventoryColumns,assets);
    case 'filtrados': {
      const filtered=filteredAssets(assets,query);
      return project(inventoryColumns,filtered);
    }
    case 'hardware': return project([...identityColumns,...locationColumns,...hardwareColumns],assets);
    case 'software': {
      const rows=assets.flatMap(a=>a.software ? a.software.split('\n').map(line=>{
        const [programa,version]=line.split('|').map(v=>v.trim());
        return {...a,programa,version,registro_software:'Registrado'};
      }) : [{...a,registro_software:'Sin información',version:null}]);
      return project([...identityColumns,...locationColumns,['programa','Programa instalado'],['version','Versión'],
        ['registro_software','Estado del registro']],rows);
    }
    case 'verificacion': {
      const rows=assets.map(a=>({...a,revision:revision(a)})).filter(a=>a.revision!=='Vigente');
      return project([...identityColumns,...locationColumns,['estado','Estado operativo'],['revision','Estado de verificación'],
        ['verificado_en','Última verificación']],rows);
    }
    case 'incompletos': {
      const rows=assets.map(a=>({...a,faltan:missingFields(a)})).filter(a=>a.faltan);
      return project([...identityColumns,...locationColumns,['faltan','Campos pendientes de completar']],rows);
    }
    case 'preparacion': {
      const {scope='',program=''}=query;
      const ram=Number(query.ram),days=Number(query.days);
      if (typeof scope!=='string' || scope.length>750 || typeof program!=='string' || program.length>120 ||
          !Number.isInteger(ram) || ram<0 || ram>9999999 || !Number.isInteger(days) || days<1 || days>3650)
        fail(400,'Criterios de preparación inválidos.');
      const rows=assets.filter(a=>!scope || roomName(a)===scope).map(a=>{
        const {status,reason}=evaluateAsset(a,{ram,program,days});
        return {...a,destino:roomName(a),status,reason,ram,program,days};
      });
      return project([['nombre','Equipo'],['destino','Destino'],['status','Resultado'],['reason','Motivo'],
        ['id','ID del equipo'],['ram','RAM mínima (GB)'],['program','Programa requerido'],['days','Vigencia (días)'],
        ['verificado_en','Última verificación']],rows);
    }
    default: return null;
  }
}

async function operationRows(kind,data,pool,org,f) {
  if(kind==='mantenimiento') return project([['id','ID'],['activo','Equipo'],['fecha','Fecha'],['titulo','Intervención'],
    ['estado','Estado'],['prioridad','Prioridad'],['tecnico','Técnico'],['real','Coste real (EUR)'],['estimado','Coste estimado (EUR)']],
    data.intervenciones.filter(row=>workMatches(row,f,data.activos)).map(row=>({...row,real:decimal(row.coste_real),estimado:decimal(row.coste_estimado)})));
  if (['garantias','caducidades'].includes(kind)) {
    const rows=data.avisos.filter(row=>kind==='caducidades' ? noticeMatches(row,f) : row.tipo==='Garantía');
    const assets=new Map(data.activos.map(a=>[a.id,a]));
    return project([['tipo','Tipo'],['id','ID de registro'],['nombre','Elemento'],['compra','Fecha de compra'],
      ['vencimiento','Vencimiento'],['dias','Días restantes'],['estado','Estado de caducidad'],['referencia','Fecha de referencia']],
      rows.map(row=>({...row,referencia:data.hoy,compra:row.tipo==='Garantía' ? assets.get(row.id)?.fecha_compra : null})));
  }
  if (kind==='licencias') return project([['id','ID de licencia'],['nombre','Producto'],['tipo','Tipo de licencia'],
    ['plazas','Plazas adquiridas'],['asignadas','Plazas asignadas'],['disponibles','Plazas disponibles'],['limite','Límite de plazas'],
    ['vencimiento','Próxima renovación'],['caducidad','Estado de caducidad'],['periodicidad','Periodicidad'],
    ['equiposTexto','Equipos asociados']],data.licencias.filter(row=>seatMatches(row,f)).map(row=>({...row,limite:row.plazas===null?'Sin límite':'Limitadas',
      caducidad:data.avisos.find(item=>item.tipo==='Licencia' && item.id===row.id)?.estado,
      equiposTexto:row.equipos.map(a=>a.nombre).join(' · ')})));
  if (kind==='costes-licencias') return project([['id','ID de licencia'],['nombre','Producto'],['periodicidad','Periodicidad'],
    ['ubicacion','Ubicación'],['plazas','Plazas asignadas'],['estimado_unico','Único estimado (EUR)'],['real_unico','Único real (EUR)'],
    ['estimado_mensual','Equivalente mensual estimado (EUR)'],['real_mensual','Equivalente mensual real (EUR)'],
    ['estimado_anual','Equivalente anual estimado (EUR)'],['real_anual','Equivalente anual real (EUR)']],
    data.licencias.flatMap(row=>row.costes.distribucion.map(location=>{
      const amounts=Object.fromEntries(['estimado','real'].flatMap(category=>['unico','mensual','anual'].map(period=>{
        const key=category+'_'+period;
        return [key,decimal(location[key])];
      })));
      return {id:row.id,nombre:row.nombre,periodicidad:row.periodicidad,ubicacion:location.ubicacion,plazas:location.plazas,...amounts};
    })));
  if (kind==='certificados') return project([['id','ID de certificado'],['nombre','Certificado'],['servicio','Servicio'],
    ['dominio','Dominio'],['activo','Equipo asociado'],['vencimiento','Vencimiento']],data.certificados);
  if (kind==='intervenciones') {
    const {rows}=await pool.query(`SELECT h.entidad_id AS id,h.fecha,h.accion,u.email AS autor,
      h.antes->>'estado' AS anterior,h.despues->>'estado' AS estado,
      h.despues->>'fecha' AS fecha_intervencion,h.despues->>'titulo' AS titulo,h.despues->>'prioridad' AS prioridad,
      h.despues->>'coste_estimado' AS coste_estimado,h.despues->>'coste_real' AS coste_real,
      a.nombre AS equipo,a.id AS activo_id,t.email AS tecnico
      FROM historial_operaciones h
      JOIN intervenciones i ON i.id=h.entidad_id AND i.organizacion_id=h.organizacion_id
      JOIN activos a ON a.id=i.activo_id AND a.organizacion_id=h.organizacion_id
      LEFT JOIN usuarios u ON u.id=h.autor_id
      LEFT JOIN usuarios t ON t.id=(h.despues->>'tecnico_id')::integer
      WHERE h.organizacion_id=$1 AND h.entidad='intervenciones' ORDER BY h.id DESC`,[org]);
    return project([['id','ID de intervención'],['activo_id','ID del equipo'],['equipo','Equipo'],['titulo','Intervención'],
      ['fecha_intervencion','Fecha de intervención'],['fecha','Fecha del evento (UTC)'],['autor','Autor'],['accion','Acción'],
      ['anterior','Estado anterior'],['estado','Estado registrado'],['prioridad','Prioridad'],['tecnico','Técnico responsable'],
      ['coste_estimado','Coste estimado (EUR)'],['coste_real','Coste real (EUR)']],
      rows.map(r=>({...r,coste_estimado:decimal(r.coste_estimado),coste_real:decimal(r.coste_real)})));
  }
}

function installExportRoutes(app,pool,permission,loadAssets) {
  const reports=require('./reports');
  for(const kind of ['resumen','caducidades']) for(const format of ['md','json']){
    app.get('/api/exportaciones/'+kind+'.'+format,...permission('exportar'),async(req,res)=>{
      const org=req.member.organizacion_id;
      if(kind==='resumen'){
        const rows=reports.summary(filteredAssets(await loadAssets(org),req.query));
        return reports.sendReport(res,kind,format,rows);
      }
      const ops=await loadOperations(pool,org);
      reports.sendReport(res,kind,format,reports.notices(ops,req.query),ops.hoy);
    });
  }
  for(const csv of [false,true]) app.get('/api/renovacion'+(csv?'/csv':''),...permission(csv?'exportar':'consultar'),async(req,res)=>{
    reports.sendRenewal(res,await loadOperations(pool,req.member.organizacion_id),req.query,csv);
  });
  async function send(req,res,kind) {
    const org=req.member.organizacion_id;
    const assetReports=['inventario','filtrados','hardware','software','verificacion','incompletos','preparacion'];
    const operationReports=['mantenimiento','garantias','caducidades','licencias','costes-licencias','certificados','intervenciones'];
    if (assetReports.includes(kind)) return sendCSV(res,kind,inventoryRows(kind,await loadAssets(org),req.query));
    if (operationReports.includes(kind)) {
      const operations=await loadOperations(pool,org);
      return sendCSV(res,kind,await operationRows(kind,operations,pool,org,req.query),operations.hoy);
    }
    fail(404,'Informe no disponible.');
  }
  app.get('/api/activos/exportar',...permission('exportar'),(req,res)=>send(req,res,'inventario'));
  app.get('/api/exportaciones/:informe',...permission('exportar'),(req,res)=>send(req,res,req.params.informe));
}
module.exports = { installExportRoutes, inventoryRows, readFilters, inventoryColumns };
