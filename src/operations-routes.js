const { withOrganization } = require('./organization');
const { interventionStates, priorities, classes, fail, id, text, choice, boolean, date, money, expiry, todayMadrid, expiryStatus } = require('./operations-values');
const { licenseCosts, summarizeCosts } = require('./operations-costs');

const entities = ['intervenciones','licencias','certificados','garantias'];

function dueNotices(licenses, certificates, assets, today) {
  const sources = [
    ...licenses.map(l=>({tipo:'Licencia',id:l.id,nombre:l.nombre,vencimiento:l.vencimiento,sin_caducidad:l.sin_caducidad})),
    ...certificates.map(c=>({tipo:'Certificado',id:c.id,nombre:c.nombre,vencimiento:c.vencimiento,sin_caducidad:false})),
    ...assets.filter(a=>!a.archivado).map(a=>({tipo:'Garantía',id:a.id,nombre:a.nombre,vencimiento:a.fin_garantia,
      sin_caducidad:a.garantia_sin_caducidad})),
  ];
  return sources.map(item=>({...item,...expiryStatus(item.vencimiento,item.sin_caducidad,today)}))
    .sort((a,b)=>(a.dias ?? Infinity)-(b.dias ?? Infinity) || a.tipo.localeCompare(b.tipo,'es') || a.id-b.id);
}

async function loadOperations(pool, org) {
  const [assets,members,work,licenses,certificates] = await Promise.all([
    pool.query(`SELECT a.id,a.nombre,a.archivado,a.estado,a.fin_garantia::text,a.fecha_compra::text,
      a.garantia_sin_caducidad,a.adquisicion_estimada,a.adquisicion_real,
      count(i.id) FILTER (WHERE i.clase='Avería' AND i.estado<>'Cancelada')::int AS averias,
      sum(i.coste_estimado) AS mantenimiento_estimado,sum(i.coste_real) AS mantenimiento_real,
      count(i.id) FILTER (WHERE i.coste_estimado IS NULL)::int AS estimados_desconocidos,
      count(i.id) FILTER (WHERE i.coste_real IS NULL)::int AS reales_desconocidos
      FROM activos a LEFT JOIN intervenciones i ON i.organizacion_id=a.organizacion_id AND i.activo_id=a.id
      WHERE a.organizacion_id=$1 GROUP BY a.id ORDER BY a.nombre,a.id`,[org]),
    pool.query(`SELECT u.id,u.email,m.rol FROM miembros m JOIN usuarios u ON u.id=m.usuario_id
      WHERE m.organizacion_id=$1 ORDER BY u.email`,[org]),
    pool.query(`SELECT i.id,i.activo_id,i.tecnico_id,i.titulo,i.descripcion,i.estado,i.prioridad,i.clase,
      i.fuera_servicio,i.fecha::text,i.coste_estimado,i.coste_real,a.nombre AS activo,u.email AS tecnico
      FROM intervenciones i JOIN activos a ON a.id=i.activo_id LEFT JOIN usuarios u ON u.id=i.tecnico_id
      WHERE i.organizacion_id=$1 ORDER BY i.fecha DESC,i.id DESC`,[org]),
    pool.query(`SELECT l.id,l.nombre,l.tipo,l.plazas,l.responsable_id,l.vencimiento::text,l.sin_caducidad,
      l.periodicidad,l.coste_estimado,l.coste_real,u.email AS responsable,
      coalesce(jsonb_agg(jsonb_build_object('id',a.id,'nombre',a.nombre,'ubicacion_id',a.ubicacion_id,
        'ubicacion',nullif(concat_ws(' / ',a.pais,a.region,a.localidad,a.edificio,a.planta,a.espacio),''),'archivado',a.archivado)
        ORDER BY a.id) FILTER (WHERE a.id IS NOT NULL),'[]') AS equipos
      FROM licencias l LEFT JOIN usuarios u ON u.id=l.responsable_id
      LEFT JOIN asignaciones_licencia z ON z.organizacion_id=l.organizacion_id AND z.licencia_id=l.id AND z.liberada_en IS NULL
      LEFT JOIN activos a ON a.organizacion_id=z.organizacion_id AND a.id=z.activo_id
      WHERE l.organizacion_id=$1 GROUP BY l.id,u.email ORDER BY l.nombre,l.id`,[org]),
    pool.query(`SELECT c.id,c.nombre,c.servicio,c.dominio,c.activo_id,c.vencimiento::text,a.nombre AS activo
      FROM certificados c LEFT JOIN activos a ON a.id=c.activo_id
      WHERE c.organizacion_id=$1 ORDER BY c.nombre,c.id`,[org]),
  ]);
  const today = todayMadrid();
  const enriched = licenses.rows.map(l=>({...l,asignadas:l.equipos.length,
    disponibles:l.plazas === null ? null : l.plazas-l.equipos.length, costes:licenseCosts(l)}));
  return { hoy:today, zona_horaria:'Europe/Madrid', activos:assets.rows, miembros:members.rows, intervenciones:work.rows,
    licencias:enriched, certificados:certificates.rows,
    avisos:dueNotices(enriched,certificates.rows,assets.rows,today), costes_licencias:summarizeCosts(enriched) };
}

async function asset(db,org,value,newLink = false) {
  const result = await db.query('SELECT id FROM activos WHERE organizacion_id=$1 AND id=$2 AND (NOT $3 OR NOT archivado)',
    [org,value,newLink]);
  if (!result.rowCount) fail(404,'Activo no disponible.');
}

async function member(db,org,value,technical = false) {
  if (value === null) return;
  const result = await db.query("SELECT rol FROM miembros WHERE organizacion_id=$1 AND usuario_id=$2 AND (NOT $3 OR rol IN ('Administrador','Tecnico'))",
    [org,value,technical]);
  if (!result.rowCount) fail(404,technical ? 'Técnico no disponible.' : 'Responsable no disponible.');
}

function installOperationsRoutes(app,pool,permission) {
  const base = '/api/operaciones';
  function write(access, handler, status = 200) {
    return [...permission(access), async (req,res)=>{
      const result = await withOrganization(pool,req.session.userId,access,(db,org)=>handler(db,org,req));
      res.status(status).json(result);
    }];
  }
  async function requireRow(db,sql,params) {
    const { rows } = await db.query(sql,params);
    if (!rows.length) fail(404,'Registro no disponible.');
    return rows[0];
  }
  app.get(base,...permission('consultar'),async (req,res)=>{
    res.json(await loadOperations(pool,req.member.organizacion_id));
  });
  app.get(base+'/avisos',...permission('consultar'),async (req,res)=>{
    const {hoy,zona_horaria,avisos} = await loadOperations(pool,req.member.organizacion_id);
    res.json({hoy,zona_horaria,avisos});
  });
  app.get(base+'/historial/:entidad/:id',...permission('consultar'),async (req,res)=>{
    const entity = choice(req.params.entidad,entities);
    const record = id(req.params.id);
    const { rows } = await pool.query(`
      SELECT h.id,h.fecha,h.entidad,h.accion,h.antes,h.despues,u.email AS autor
      FROM historial_operaciones h LEFT JOIN usuarios u ON u.id=h.autor_id
      WHERE h.organizacion_id=$1 AND ((h.entidad=$2 AND h.entidad_id=$3) OR
        ($2='licencias' AND h.entidad='asignaciones_licencia' AND h.despues->>'licencia_id'=$3::integer::text))
      ORDER BY h.id DESC`,[req.member.organizacion_id,entity,record]);
    res.json(rows);
  });

  function saveIntervention(edit) {
    return async (db,org,req)=>{
      const body = req.body || {};
      const current = edit ? await requireRow(db,'SELECT * FROM intervenciones WHERE organizacion_id=$1 AND id=$2',
        [org,id(req.params.id)]) : null;
      const activeId = current ? current.activo_id : id(body.activo_id);
      const technician = id(body.tecnico_id,true);
      if (current && body.activo_id != null && id(body.activo_id) !== activeId) fail(400,'El activo de una intervención existente es fijo.');
      await asset(db,org,activeId,!edit);
      await member(db,org,technician,technician !== current?.tecnico_id);
      const state = choice(body.estado,interventionStates);
      const params = [org,activeId,technician,text(body.titulo,160,true),text(body.descripcion,4000)||'',
        state,choice(body.prioridad,priorities),choice(body.clase,classes),boolean(body.fuera_servicio),
        date(body.fecha,true),money(body.coste_estimado),money(body.coste_real)];
      return edit
        ? requireRow(db,`UPDATE intervenciones SET tecnico_id=$3,titulo=$4,descripcion=$5,estado=$6,
          prioridad=$7,clase=$8,fuera_servicio=$9,fecha=$10,coste_estimado=$11,coste_real=$12
          WHERE organizacion_id=$1 AND activo_id=$2 AND id=$13 RETURNING id`,[...params,current.id])
        : requireRow(db,`INSERT INTO intervenciones(organizacion_id,activo_id,tecnico_id,titulo,descripcion,estado,
          prioridad,clase,fuera_servicio,fecha,coste_estimado,coste_real)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,params);
    };
  }
  app.post(base+'/intervenciones',...write('editar',saveIntervention(false),201));
  app.put(base+'/intervenciones/:id',...write('editar',saveIntervention(true)));

  function saveLicense(edit) {
    return async (db,org,req)=>{
      const body = req.body || {};
      const type = choice(body.tipo,['Perpetua','Suscripción','Otra']);
      const period = choice(body.periodicidad,['Único','Mensual','Anual']);
      const responsible = id(body.responsable_id,true);
      await member(db,org,responsible);
      const [due,perpetual] = expiry(body);
      if (type==='Perpetua' && (!perpetual || period!=='Único')) fail(400,'Una licencia perpetua tiene pago único y carece de vencimiento.');
      if (type==='Suscripción' && period==='Único') fail(400,'Elige un periodo de facturación de la suscripción.');
      const seats = body.plazas == null || body.plazas === '' ? null : Number(body.plazas);
      if (seats !== null && (!['number','string'].includes(typeof body.plazas) || !/^\d{1,9}$/.test(String(body.plazas))))
        fail(400,'Número de plazas inválido.');
      const params = [org,text(body.nombre,160,true),type,seats,responsible,due,perpetual,period,
        money(body.coste_estimado),money(body.coste_real)];
      return edit ? requireRow(db,`UPDATE licencias SET nombre=$2,tipo=$3,plazas=$4,responsable_id=$5,
        vencimiento=$6,sin_caducidad=$7,periodicidad=$8,coste_estimado=$9,coste_real=$10 WHERE organizacion_id=$1 AND id=$11
        RETURNING id`,[...params,id(req.params.id)]) :
        requireRow(db,`INSERT INTO licencias(organizacion_id,nombre,tipo,plazas,responsable_id,vencimiento,
          sin_caducidad,periodicidad,coste_estimado,coste_real) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,params);
    };
  }
  app.post(base+'/licencias',...write('administrar',saveLicense(false),201));
  app.put(base+'/licencias/:id',...write('administrar',saveLicense(true)));
  app.post(base+'/licencias/:id/asignaciones',...write('administrar',async(db,org,req)=>{
    const license = id(req.params.id), active = id(req.body?.activo_id);
    await requireRow(db,'SELECT id FROM licencias WHERE organizacion_id=$1 AND id=$2',[org,license]);
    await asset(db,org,active,true);
    const duplicate = await db.query(`SELECT id FROM asignaciones_licencia WHERE organizacion_id=$1
      AND licencia_id=$2 AND activo_id=$3 AND liberada_en IS NULL`,[org,license,active]);
    if (duplicate.rowCount) fail(409,'El equipo ya está asociado a esta licencia.');
    return requireRow(db,`INSERT INTO asignaciones_licencia(organizacion_id,licencia_id,activo_id)
      VALUES ($1,$2,$3) RETURNING id`,[org,license,active]);
  },201));
  app.post(base+'/licencias/:id/liberaciones',...write('administrar',(db,org,req)=>requireRow(db,
    `UPDATE asignaciones_licencia SET liberada_en=clock_timestamp()
      WHERE organizacion_id=$1 AND licencia_id=$2 AND activo_id=$3 AND liberada_en IS NULL RETURNING id`,
    [org,id(req.params.id),id(req.body?.activo_id)])));

  app.post(base+'/licencias/:id/renovaciones',...write('administrar',async(db,org,req)=>{
    const record = await requireRow(db,'SELECT id,tipo FROM licencias WHERE organizacion_id=$1 AND id=$2',[org,id(req.params.id)]);
    const due = date(req.body?.vencimiento,true);
    if (record.tipo==='Perpetua') fail(400,'Una licencia perpetua carece de renovación por caducidad.');
    await db.query("SELECT set_config('app.renovacion','sí',true)");
    return requireRow(db,'UPDATE licencias SET vencimiento=$3,sin_caducidad=false WHERE organizacion_id=$1 AND id=$2 RETURNING id',
      [org,record.id,due]);
  }));

  function saveCertificate(edit) {
    return async(db,org,req)=>{
      const body = req.body || {};
      const associated = id(body.activo_id,true);
      if (associated !== null) await asset(db,org,associated);
      const service = text(body.servicio,160), domain = text(body.dominio,253);
      if (!service && !domain && associated === null) fail(400,'Indica un servicio, dominio o activo.');
      const params = [org,text(body.nombre,160,true),service,domain,associated,date(body.vencimiento)];
      return edit
        ? requireRow(db,`UPDATE certificados SET nombre=$2,servicio=$3,dominio=$4,activo_id=$5,vencimiento=$6
          WHERE organizacion_id=$1 AND id=$7 RETURNING id`,[...params,id(req.params.id)])
        : requireRow(db,`INSERT INTO certificados(organizacion_id,nombre,servicio,dominio,activo_id,vencimiento)
          VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,params);
    };
  }
  app.post(base+'/certificados',...write('administrar',saveCertificate(false),201));
  app.put(base+'/certificados/:id',...write('administrar',saveCertificate(true)));
  app.post(base+'/certificados/:id/renovaciones',...write('administrar',async(db,org,req)=>{
    await db.query("SELECT set_config('app.renovacion','sí',true)");
    return requireRow(db,'UPDATE certificados SET vencimiento=$3 WHERE organizacion_id=$1 AND id=$2 RETURNING id',
      [org,id(req.params.id),date(req.body?.vencimiento,true)]);
  }));
  function saveWarranty(renew) {
    return async(db,org,req)=>{
      const [due,perpetual] = expiry(req.body || {});
      if (renew && !due && !perpetual) fail(400,'Indica la nueva caducidad de la garantía.');
      if (renew) await db.query("SELECT set_config('app.renovacion','sí',true)");
      const result = await db.query(`UPDATE activos SET fin_garantia=$3,garantia_sin_caducidad=$4
        WHERE organizacion_id=$1 AND id=$2 AND (fecha_compra IS NULL OR $3::date IS NULL OR fecha_compra <= $3::date)
        RETURNING id`,[org,id(req.params.id),due,perpetual]);
      if (!result.rowCount) {
        await asset(db,org,id(req.params.id));
        fail(400,'La garantía no puede vencer antes de la compra.');
      }
      return result.rows[0];
    };
  }
  app.put(base+'/garantias/:id',...write('administrar',saveWarranty(false)));
  app.post(base+'/garantias/:id/renovaciones',...write('administrar',saveWarranty(true)));
  app.put(base+'/adquisiciones/:id',...write('administrar',(db,org,req)=>requireRow(db,
    'UPDATE activos SET adquisicion_estimada=$3,adquisicion_real=$4 WHERE organizacion_id=$1 AND id=$2 RETURNING id',
    [org,id(req.params.id),money(req.body?.coste_estimado),money(req.body?.coste_real)])));
}

module.exports = { installOperationsRoutes, dueNotices, loadOperations };
