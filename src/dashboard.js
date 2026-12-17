const {dimensions,dimension,missingFields} = require('../public/asset-filters');
const {revision} = require('../public/preparacion');
const {workMatches} = require('../public/operation-filters');
const {loadOperations} = require('./operations-routes');

function summarize(assets,ops) {
  const groups={};
  for (const key of Object.keys(dimensions)) {
    const counts=new Map();
    for (const a of assets) {
      const label=dimension(a,key);
      counts.set(label,(counts.get(label)||0)+1);
    }
    groups[key]=[...counts].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0],'es'));
  }
  const count=fn=>assets.filter(fn).length;
  const open=ops.intervenciones.filter(row=>workMatches(row,{seguimiento:'Abiertas'}));
  const seats=key=>ops.licencias.reduce((sum,row)=>sum+(row[key]??0),0);
  const notices={};
  for(const {tipo,estado} of ops.avisos) {
    notices[tipo]??={};
    notices[tipo][estado]=(notices[tipo][estado]||0)+1;
  }
  return {groups,notices,today:ops.hoy,total:assets.length,active:count(a=>a.estado==='Activo'),
    maintenance:count(a=>a.estado==='En mantenimiento'),retired:count(a=>a.estado==='Baja'),
    pending:count(a=>revision(a)!=='Vigente'),expired:count(a=>revision(a)==='Revisar'),
    incomplete:count(missingFields),noOwner:count(a=>!a.responsable?.trim()),noRoom:count(a=>!a.ubicacion_id),
    open:open.length,high:open.filter(i=>i.prioridad==='Alta').length,urgent:open.filter(i=>i.prioridad==='Urgente').length,
    assigned:seats('asignadas'),available:seats('disponibles')};
}

async function dashboard(pool,org,loadAssets) {
  const [assets,ops,stats,events]=await Promise.all([
    loadAssets(org),loadOperations(pool,org),
    pool.query(`SELECT (SELECT sum(coste_real) FROM intervenciones WHERE organizacion_id=$1) AS coste,
      (SELECT nullif(sum(filas*columnas),0) FROM ubicaciones WHERE organizacion_id=$1) -
      (SELECT count(*) FROM activos WHERE organizacion_id=$1 AND NOT archivado AND puesto IS NOT NULL) AS libres`,[org]),
    pool.query(`SELECT h.fecha,h.accion,a.nombre,'equipos' AS entidad,a.id AS equipo
      FROM historial h JOIN activos a ON a.id=h.activo_id WHERE a.organizacion_id=$1 AND NOT a.archivado
      UNION ALL
      SELECT h.fecha,h.accion,coalesce(h.despues->>'titulo',h.despues->>'nombre'),h.entidad,NULL
      FROM historial_operaciones h WHERE h.organizacion_id=$1 AND h.entidad IN ('intervenciones','licencias','certificados')
      ORDER BY fecha DESC NULLS LAST LIMIT 6`,[org]),
  ]);
  return {...summarize(assets,ops),...stats.rows[0],events:events.rows};
}
module.exports={dashboard,summarize};
