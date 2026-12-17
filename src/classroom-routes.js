const { sendCSV } = require('./csv');
const { withOrganization } = require('./organization');
const { validateRequirements, compareClassrooms, comparisonRows } = require('./classroom-comparison');

async function loadClassrooms(pool, organization) {
  const { rows } = await pool.query(`
    SELECT u.id, u.filas,u.columnas,u.primer_puesto,
      concat_ws(' / ',nullif(u.pais,''),nullif(u.region,''),nullif(u.localidad,''),
        nullif(u.edificio,''),nullif(u.planta,''),nullif(u.espacio,'')) AS nombre,
      coalesce(jsonb_agg(jsonb_build_object('id',a.id,'nombre',a.nombre,'codigo_inventario',a.codigo_inventario,
        'puesto',a.puesto,'tipo',a.tipo,'estado',a.estado,'verificado_en',a.verificado_en,'ram_gb',a.ram_gb,
        'almacenamiento_total_gb',a.almacenamiento_total_gb,'almacenamiento_libre_gb',a.almacenamiento_libre_gb,
        'almacenamiento_tipo',a.almacenamiento_tipo,'software',a.software,'virtualizacion',a.virtualizacion)
        ORDER BY a.id) FILTER (WHERE a.id IS NOT NULL),'[]') AS equipos
    FROM ubicaciones u LEFT JOIN activos a ON a.organizacion_id=u.organizacion_id
      AND a.ubicacion_id=u.id AND NOT a.archivado
    WHERE u.organizacion_id=$1 GROUP BY u.id ORDER BY u.id`, [organization]);
  return rows;
}

function installClassroomRoutes(app,pool,permission) {
  const {budget,budgetRows}=require('./budget');
  for(const csv of [false,true]) {
    app.post('/api/presupuesto'+(csv?'/csv':''),...permission(csv?'exportar':'consultar'),async(req,res)=>{
      const requirements=validateRequirements(req.body?.requisitos);
      if(!requirements) return res.status(400).json({error:'Compara las aulas antes de presupuestar.'});
      const rooms=await loadClassrooms(pool,req.member.organizacion_id);
      const room=rooms.find(r=>r.id===req.body.aula);
      if(!room) return res.status(404).json({error:'Ubicación no disponible.'});
      const result=budget(compareClassrooms([room],requirements)[0],req.body.precios);
      if(csv) return sendCSV(res,'presupuesto',budgetRows(result));
      res.json(result);
    });
  }
  function evaluate(exportCsv) {
    return async (req,res) => {
      const requirements = validateRequirements(req.body);
      if (!requirements) return res.status(400).json({error:'Revisa los requisitos. Usa versiones mínimas numéricas separadas por puntos.'});
      const rooms = await loadClassrooms(pool,req.member.organizacion_id);
      const now = Date.now();
      const results = compareClassrooms(rooms,requirements,now);
      const date = new Date(now).toISOString();
      if (!exportCsv) return res.json({ aulas:results, fecha:date });
      sendCSV(res,'comparacion-aulas',comparisonRows(requirements,results,date));
    };
  }
  app.post('/api/comparacion', ...permission('consultar'), evaluate(false));
  app.post('/api/comparacion/exportar', ...permission('exportar'), evaluate(true));
  app.get('/api/perfiles-preparacion', ...permission('consultar'), async (req,res) => {
    const result = await pool.query('SELECT id,nombre,requisitos FROM perfiles_preparacion WHERE organizacion_id=$1 ORDER BY nombre,id',
      [req.member.organizacion_id]);
    res.json(result.rows);
  });
  function saveProfile(edit) {
    return async (req,res) => {
      const name = typeof req.body?.nombre === 'string' ? req.body.nombre.trim() : '';
      const requirements = validateRequirements(req.body?.requisitos);
      const id = Number(req.params.id);
      if (!name || name.length > 100 || !requirements ||
          (edit && (!Number.isInteger(id) || id < 1 || id > 2147483647))) return res.status(400).json({error:'Perfil inválido.'});
      try {
        const saved = await withOrganization(pool, req.session.userId, 'editar', async (db,org) => {
          const args = [org,name,JSON.stringify(requirements)];
          return edit
            ? db.query('UPDATE perfiles_preparacion SET nombre=$2,requisitos=$3 WHERE organizacion_id=$1 AND id=$4 RETURNING id,nombre,requisitos',[...args,id])
            : db.query('INSERT INTO perfiles_preparacion(organizacion_id,nombre,requisitos) VALUES ($1,$2,$3) RETURNING id,nombre,requisitos',args);
        });
        if (!saved.rowCount) return res.status(404).json({error:'Perfil no disponible.'});
        res.status(edit ? 200 : 201).json(saved.rows[0]);
      } catch (error) {
        if (error.code === '23505') return res.status(409).json({error:'Ya existe un perfil con ese nombre.'});
        throw error;
      }
    };
  }
  app.post('/api/perfiles-preparacion', ...permission('editar'), saveProfile(false));
  app.put('/api/perfiles-preparacion/:id', ...permission('editar'), saveProfile(true));
}
module.exports = { installClassroomRoutes };
