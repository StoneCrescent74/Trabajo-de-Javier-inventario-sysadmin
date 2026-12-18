const { withOrganization } = require('./organization');

const address = ['pais', 'region', 'localidad', 'edificio', 'planta', 'espacio'];
const positiveId = (value) => Number.isInteger(value) && value > 0 && value <= 2147483647;
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function installLocationRoutes(app, pool, permission) {
  app.get('/api/ubicaciones', ...permission('consultar'), async (req, res) => {
    const { rows } = await pool.query(`SELECT u.*,
      coalesce(jsonb_agg(jsonb_build_object('id',a.id,'nombre',a.nombre,'puesto',a.puesto,
        'tipo',a.tipo,'estado',a.estado,'verificado_en',a.verificado_en) ORDER BY a.id)
        FILTER (WHERE a.id IS NOT NULL),'[]') AS equipos
      FROM ubicaciones u LEFT JOIN activos a ON a.organizacion_id=u.organizacion_id
        AND a.ubicacion_id=u.id AND NOT a.archivado
      WHERE u.organizacion_id=$1 GROUP BY u.id ORDER BY u.edificio,u.planta,u.espacio,u.id`,
      [req.member.organizacion_id]);
    res.json(rows);
  });

  function saveLocation(edit) {
    return async (req, res) => {
      const body = req.body || {};
      const id = Number(req.params.id);
      const names = address.map(key => typeof body[key] === 'string' ? body[key].trim() : '');
      const { filas, columnas, primer_puesto: first } = body;
      if ((edit && !positiveId(id)) || !names.some(Boolean) || names.some(name => name.length > 120) ||
          ![filas, columnas, first].every(Number.isInteger) || first < 0 || first > 9999 ||
          !((filas === 0 && columnas === 0) || (filas >= 1 && filas <= 30 && columnas >= 1 && columnas <= 30))) {
        fail(400, 'Revisa la dirección, dimensiones y numeración.');
      }
      const result = await withOrganization(pool, req.session.userId, 'administrar', async (db, org) => {
        if (!edit) {
          return (await db.query(`INSERT INTO ubicaciones(organizacion_id,${address.join(',')},filas,columnas,primer_puesto)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, [org,...names,filas,columnas,first])).rows[0];
        }
        const updated = await db.query(`UPDATE ubicaciones SET ${address.map((key,i) => key+'=$'+(i+1)).join(',')},
          filas=$7,columnas=$8,primer_puesto=$9 WHERE organizacion_id=$10 AND id=$11 RETURNING *`,
          [...names,filas,columnas,first,org,id]);
        if (!updated.rowCount) fail(404, 'Ubicación no disponible.');
        await db.query(`UPDATE activos SET ${address.map((key,i) => key+"=nullif($"+(i+1)+",'')").join(',')}
          WHERE organizacion_id=$7 AND ubicacion_id=$8 AND (${address.join(',')}) IS DISTINCT FROM
          (${address.map((_,i) => "nullif($"+(i+1)+"::text,'')").join(',')})`, [...names,org,id]);
        return updated.rows[0];
      });
      res.status(edit ? 200 : 201).json(result);
    };
  }
  app.post('/api/ubicaciones', ...permission('administrar'), saveLocation(false));
  app.put('/api/ubicaciones/:id', ...permission('administrar'), saveLocation(true));

  function move(preview) {
    return async (req, res) => {
      const { equipos, motivo = '' } = req.body || {};
      if (!Array.isArray(equipos) || !equipos.length || equipos.length > 100 ||
          typeof motivo !== 'string' || motivo.length > 500 ||
          equipos.some(a => !a || !positiveId(a.id) || !positiveId(a.version) ||
            ![a.ubicacion_id, a.puesto].every(v => v === null || positiveId(v)) ||
            !(a.anfitrion_id === undefined || a.anfitrion_id === null || positiveId(a.anfitrion_id))) ||
          new Set(equipos.map(a => a.id)).size !== equipos.length) fail(400, 'Revisa los datos del traslado.');
      const result = await withOrganization(pool, req.session.userId, 'editar', async (db, org) => {
        await db.query('SAVEPOINT traslado');
        await db.query('SET CONSTRAINTS puesto_exclusivo DEFERRED');
        await db.query("SELECT set_config('app.motivo_traslado',$1,true)", [motivo.trim()]);
        const summary = [];
        for (const move of equipos) {
          const { rows: [old] } = await db.query(`SELECT a.id,nombre,version,ubicacion_id,puesto,anfitrion_id,
            concat_ws(' / ',a.pais,a.region,a.localidad,a.edificio,a.planta,a.espacio) AS lugar,
            u.primer_puesto+a.puesto-1 AS numero FROM activos a LEFT JOIN ubicaciones u
            ON u.id=a.ubicacion_id WHERE a.id=$1 AND a.organizacion_id=$2 AND NOT a.archivado`.replace(
            'SELECT id,nombre,version,ubicacion_id,puesto,anfitrion_id', 'SELECT a.id,nombre,version,ubicacion_id,puesto,anfitrion_id'),
            [move.id,org]);
          if (!old) fail(404, 'Equipo no disponible.');
          if (old.version !== move.version) fail(409, 'Una ficha cambió. Recarga antes de continuar.');
          const { rows: [next] } = await db.query(`UPDATE activos SET ubicacion_id=$1,puesto=$2,anfitrion_id=$3
            WHERE id=$4 AND organizacion_id=$5 RETURNING id,nombre,ubicacion_id,puesto,anfitrion_id,
            concat_ws(' / ',pais,region,localidad,edificio,planta,espacio) AS lugar,
            (SELECT primer_puesto FROM ubicaciones WHERE id=activos.ubicacion_id)+puesto-1 AS numero`,
            [move.ubicacion_id,move.puesto,move.anfitrion_id === undefined ? old.anfitrion_id : move.anfitrion_id,move.id,org]);
          summary.push({ origen:old, destino:next });
        }
        await db.query('SET CONSTRAINTS puesto_exclusivo IMMEDIATE');
        if (preview) await db.query('ROLLBACK TO SAVEPOINT traslado');
        return summary;
      });
      res.json(result);
    };
  }
  app.post('/api/traslados/previsualizar', ...permission('editar'), move(true));
  app.post('/api/traslados', ...permission('editar'), move(false));
}
module.exports = { installLocationRoutes };
