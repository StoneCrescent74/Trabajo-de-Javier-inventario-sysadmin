const express = require('express');
const path = require('node:path');
const bcrypt = require('bcrypt');
const session = require('express-session');
const connectPgSimple = require('connect-pg-simple');
const { Pool } = require('pg');
const config = require('./config');
const { hardwareFields, validatePreparationHardware } = require('./preparation-hardware');
const { checkDuplicates } = require('./asset-identity');
const { installExportRoutes } = require('./export-routes');
const { installImportRoutes, confirmImportCreation } = require('./import-routes');
const { installLocationRoutes } = require('./locations');
const { installOperationsRoutes } = require('./operations-routes');
const { installClassroomRoutes } = require('./classroom-routes');
const { roles, can, validSecret, trustedProxyNetworks } = require('./security');
const { withOrganization, createOrganization } = require('./organization');

const app = express();
const { countries, catalog } = require('./geografia');
const publicDirectory = path.join(__dirname, '..', 'public');
const sessionCookieName = 'inventario.sid';
const isProduction = config.NODE_ENV === 'production';
const { assetStatuses, validateAsset, extraFields } = require('./asset-validation');
const pool = new Pool({ connectionString: config.DATABASE_URL });
const PgSession = connectPgSimple(session);

if (!validSecret(config.SESSION_SECRET)) {
  throw new Error('SESSION_SECRET debe tener al menos 32 caracteres y no ser un marcador.');
}

// Trust forwarded headers only from explicitly configured proxy networks.
if (isProduction) app.set('trust proxy',trustedProxyNetworks(process.env.TRUSTED_PROXY_CIDRS));

app.get('/papaparse.js', (req, res) => res.sendFile(require.resolve('papaparse/papaparse.min.js')));
app.use(express.static(publicDirectory));
const { rateLimit } = require('express-rate-limit');
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const expected = process.env.RENDER_EXTERNAL_URL || req.protocol + '://' + req.get('host');
  if (req.get('origin') !== expected || req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: 'Origen no autorizado. Recarga la página.' });
  }
  next();
});
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(session({
  name: sessionCookieName,
  store: new PgSession({ pool, createTableIfMissing: false }),
  secret: config.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000,
  },
}));

app.get('/', (request, response) => {
  response.sendFile(path.join(publicDirectory, 'index.html'));
});

app.get('/registro', (request, response) => {
  response.sendFile(path.join(publicDirectory, 'registro.html'));
});

app.post('/registro', rateLimit({ windowMs: 900000, limit: 40 }), async (request, response, next) => {
  const email = typeof request.body.email === 'string'
    ? request.body.email.trim().toLowerCase()
    : '';
  const password = typeof request.body.password === 'string' ? request.body.password : '';

  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || email.length > 254
    || Array.from(password).length < 8
    || Buffer.byteLength(password, 'utf8') > 72
  ) {
    return response.redirect('/registro?error=invalid');
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const user = await client.query(
        'INSERT INTO usuarios (email, password_hash) VALUES ($1, $2) RETURNING id', [email, passwordHash]);
      await createOrganization(client, user.rows[0].id, 'Organización de ' + user.rows[0].id);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
    return response.redirect('/login?registered=1');
  } catch (error) {
    if (error.code === '23505') {
      return response.redirect('/registro?error=exists');
    }
    return next(error);
  }
});

app.get('/login', (request, response) => {
  response.sendFile(path.join(publicDirectory, 'login.html'));
});

const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => /^\/(inventario|q\/\d+)$/.test(res.getHeader('location')),
  message: 'Demasiados intentos. Espera 15 minutos.',
});
app.post('/login', loginLimit, async (request, response, next) => {
  const email = typeof request.body.email === 'string'
    ? request.body.email.trim().toLowerCase()
    : '';
  const password = typeof request.body.password === 'string' ? request.body.password : '';

  const target=request.body.equipo;
  const qr=typeof target==='string' && /^[1-9]\d{0,9}$/.test(target) && parseAssetId(target);
  try {
    const result = await pool.query(
      'SELECT id, password_hash FROM usuarios WHERE email = $1',
      [email],
    );
    const user = result.rows[0];

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return response.redirect('/login?error=invalid'+(qr?'&equipo='+qr:''));
    }

    request.session.regenerate((error) => {
      if (error) return next(error);

      request.session.userId = user.id;
      request.session.save((saveError) => {
        if (saveError) return next(saveError);
        return response.redirect(qr?'/q/'+qr:'/inventario');
      });
    });
  } catch (error) {
    return next(error);
  }
});

function requireAuthentication(request, response, next) {
  response.set('Cache-Control', 'private, no-store');
  if (!request.session.userId) {
    if (request.path.startsWith('/api/')) return response.status(401).json({error:'Inicia sesión de nuevo.'});
    return response.redirect('/login');
  }
  return next();
}

function permission(name) {
  return [requireAuthentication, async (req, res, next) => {
    const result = await pool.query(
      'SELECT m.organizacion_id, m.rol, o.nombre FROM miembros m JOIN organizaciones o ON o.id=m.organizacion_id WHERE m.usuario_id=$1',
      [req.session.userId]);
    const member = result.rows[0];
    if (!member || !can(member.rol, name)) return res.status(403).json({ error: 'Permiso insuficiente.' });
    req.member = member;
    next();
  }];
}
function parseAssetId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}
const fields = ['nombre','tipo','direccion_ip','sistema_operativo','estado', ...extraFields,
  'responsable','entorno','etiquetas','proveedor','fecha_compra','fin_garantia','notas','codigo_inventario', ...hardwareFields];
function publicFields(prefix = '') {
  return ['id', ...fields, 'creado_en','modificado_en','verificado_en','version','ubicacion_id','puesto','anfitrion_id']
    .map(key => key === 'direccion_ip' ? `host(${prefix}direccion_ip) AS direccion_ip` :
      ['fecha_compra','fin_garantia'].includes(key) ? `${prefix}${key}::text AS ${key}` : prefix + key).join(', ');
}
function validated(body) {
  const asset = validateAsset(body);
  if (!asset) return null;
  const { validateManagement } = require('./management-validation');
  return validatePreparationHardware(body, asset) && validateManagement(body, asset);
}
function fail(status, message) { const error = new Error(message); error.status = status; throw error; }
app.get('/api/me', ...permission('consultar'), (req, res) => res.json({...req.member,usuario_id:req.session.userId}));
app.get('/api/paises', ...permission('consultar'), (req, res) => res.json(countries));
app.get('/api/paises/:codigo', ...permission('consultar'), (req, res) => res.json(catalog.get(req.params.codigo) || []));
app.get('/api/activos', ...permission('consultar'), async (req, res) => {
  const estado = req.query.estado && req.query.estado !== 'Todos' ? req.query.estado : null;
  if (estado && !assetStatuses.includes(estado)) return res.status(400).json({ error: 'Estado inválido.' });
  const result = await pool.query(`SELECT ${publicFields()} FROM activos
    WHERE organizacion_id=$1 AND NOT archivado AND ($2::text IS NULL OR estado=$2) ORDER BY id DESC`,
    [req.member.organizacion_id, estado]);
  res.json(result.rows);
});
async function inventoryFor(org) {
  const result=await pool.query(`SELECT ${publicFields()} FROM activos WHERE organizacion_id=$1 AND NOT archivado ORDER BY id DESC`,[org]);
  return result.rows;
}
installExportRoutes(app,pool,permission,inventoryFor);
const { dashboard } = require('./dashboard');
app.get('/api/panel', ...permission('consultar'), async (req,res)=>{
  res.json(await dashboard(pool,req.member.organizacion_id,inventoryFor));
});
async function insertAsset(client,org,actor,asset) {
    const values = fields.map(key => asset[key] === '' ? null : asset[key] ?? null);
    const result = await client.query(`INSERT INTO activos(organizacion_id,usuario_id,${fields.join(',')})
      VALUES ($1,$2,${fields.map((_, i) => '$' + (i+3)).join(',')}) RETURNING ${publicFields()}`,
      [org,actor,...values]);
    return result.rows[0];
}
require('./bulk-csv').installBulk(app,pool,permission,{validated,insertAsset,organizationEvent,secret:config.SESSION_SECRET});
app.post('/api/activos', ...permission('editar'), async (req, res) => {
  const asset = validated(req.body);
  if (!asset) return res.status(400).json({ error: 'Revisa los datos del equipo.' });
  const row = await withOrganization(pool, req.session.userId, 'editar', async (client, org) => {
    if (req.body.token_importacion !== undefined)
      await confirmImportCreation(client,org,req.session.userId,req.body.token_importacion,config.SESSION_SECRET);
    await checkDuplicates(client, org, asset);
    return insertAsset(client,org,req.session.userId,asset);
  });
  res.status(201).json(row);
});
app.put('/api/activos/:id', ...permission('editar'), async (req, res) => {
  const id = parseAssetId(req.params.id), asset = validated(req.body);
  const version = Number(req.body?.version);
  if (!id || !asset || !Number.isSafeInteger(version) || version < 1)
    return res.status(400).json({ error: 'Revisa la ficha y su versión.' });
  const row = await withOrganization(pool, req.session.userId, 'editar', async (client, org) => {
    const current = await client.query('SELECT version FROM activos WHERE id=$1 AND organizacion_id=$2 AND NOT archivado', [id,org]);
    if (!current.rowCount) fail(404, 'Equipo no disponible.');
    if (current.rows[0].version !== version) fail(409, 'La ficha cambió. Recárgala antes de editar.');
    await checkDuplicates(client, org, asset, id);
    // Los campos omitidos por clientes antiguos se conservan.
    const dates = await client.query('SELECT fecha_compra,fin_garantia FROM activos WHERE id=$1 AND organizacion_id=$2', [id,org]);
    const dateString = d => d instanceof Date ? [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-') : d;
    const purchase = Object.hasOwn(asset,'fecha_compra') ? asset.fecha_compra : dateString(dates.rows[0].fecha_compra);
    const warranty = Object.hasOwn(asset,'fin_garantia') ? asset.fin_garantia : dateString(dates.rows[0].fin_garantia);
    if (purchase && warranty && warranty < purchase) fail(400, 'La garantía no puede terminar antes de la compra.');
    const keys = fields.filter(key => Object.hasOwn(asset, key));
    const values = keys.map(key => asset[key] === '' ? null : asset[key] ?? null);
    const result = await client.query(`UPDATE activos SET ${keys.map((key,i) => key+'=$'+(i+3)).join(',')}
      WHERE id=$1 AND organizacion_id=$2 RETURNING ${publicFields()}`, [id,org,...values]);
    return result.rows[0];
  });
  res.json(row);
});
app.get('/api/activos/:id/historial', ...permission('consultar'), async (req, res) => {
  const id = parseAssetId(req.params.id);
  if (!id) return res.sendStatus(400);
  const result = await pool.query(`SELECT h.fecha,h.antes,h.despues,h.autor_id,h.accion,h.traslado,u.email AS autor
    FROM historial h JOIN activos a ON a.id=h.activo_id LEFT JOIN usuarios u ON u.id=h.autor_id
    WHERE a.id=$1 AND a.organizacion_id=$2 ORDER BY h.id DESC`, [id,req.member.organizacion_id]);
  res.json(result.rows);
});
app.get('/api/auditoria', ...permission('administrar'), async (req, res) => {
  const offset = Number(req.query.offset || 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483647) return res.sendStatus(400);
  const result = await pool.query(`SELECT e.*,u.email FROM (
    SELECT h.id,h.activo_id,h.fecha,h.accion,h.autor_id,'activo' AS origen,NULL::text AS detalle
    FROM historial h JOIN activos a ON a.id=h.activo_id WHERE a.organizacion_id=$1
    UNION ALL
    SELECT id,NULL::integer,fecha,accion,autor_id,'organizacion',detalle
    FROM eventos_organizacion WHERE organizacion_id=$1
    ) e LEFT JOIN usuarios u ON u.id=e.autor_id
    ORDER BY e.fecha DESC,e.origen,e.id DESC LIMIT 200 OFFSET $2`, [req.member.organizacion_id,offset]);
  res.json(result.rows);
});
async function organizationEvent(client, org, actor, action, detail, revision=null) {
  await client.query('INSERT INTO eventos_organizacion(organizacion_id,autor_id,accion,detalle,revision_csv) VALUES ($1,$2,$3,$4,$5)',
    [org,actor,action,detail,revision]);
}
app.get('/api/archivados', ...permission('consultar'), async (req, res) => {
  const result = await pool.query('SELECT id,nombre,serie FROM activos WHERE organizacion_id=$1 AND archivado ORDER BY id DESC', [req.member.organizacion_id]);
  res.json(result.rows);
});
function changeAsset(set, condition, access) {
  return async (req, res) => {
    const id = parseAssetId(req.params.id);
    if (!id) return res.sendStatus(400);
    await withOrganization(pool, req.session.userId, access, async (client, org) => {
      if (condition === 'archivado') {
        const old = await client.query('SELECT nombre,serie,host(direccion_ip) AS direccion_ip FROM activos WHERE id=$1 AND organizacion_id=$2 AND archivado', [id,org]);
        if (!old.rowCount) fail(404, 'Equipo no disponible.');
        await checkDuplicates(client, org, old.rows[0], id);
      }
      const result = await client.query(`UPDATE activos SET ${set} WHERE id=$1 AND organizacion_id=$2 AND ${condition}`, [id,org]);
      if (!result.rowCount) fail(404, 'Equipo no disponible.');
    });
    res.sendStatus(204);
  };
}
app.post('/api/activos/:id/verificar', ...permission('editar'), changeAsset('verificado_en=clock_timestamp()', 'NOT archivado', 'editar'));
app.post('/api/activos/:id/restaurar', ...permission('archivar'), changeAsset('archivado=false', 'archivado', 'archivar'));
app.delete('/api/activos/:id', ...permission('archivar'), changeAsset('archivado=true', 'NOT archivado', 'archivar'));

app.get('/api/usuarios', ...permission('administrar'), async (req, res) => {
  const result = await pool.query(`SELECT u.id,u.email,m.rol FROM miembros m JOIN usuarios u ON u.id=m.usuario_id
    WHERE m.organizacion_id=$1 ORDER BY u.email`, [req.member.organizacion_id]);
  res.json(result.rows);
});
app.post('/api/usuarios', ...permission('administrar'), async (req, res) => {
  const { email, password, rol } = req.body || {};
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== 'string' || Array.from(password).length < 8 || Buffer.byteLength(password) > 72 || !roles.includes(rol))
    return res.status(400).json({ error: 'Datos de usuario inválidos.' });
  const hash = await bcrypt.hash(password, 12);
  await withOrganization(pool, req.session.userId, 'administrar', async (client, org) => {
    const user = await client.query('INSERT INTO usuarios(email,password_hash) VALUES ($1,$2) RETURNING id', [email.trim().toLowerCase(),hash]);
    await client.query('INSERT INTO miembros(organizacion_id,usuario_id,rol) VALUES ($1,$2,$3)', [org,user.rows[0].id,rol]);
    await organizationEvent(client,org,req.session.userId,'alta_usuario','Usuario #' + user.rows[0].id + ' · ' + rol);
  });
  res.sendStatus(201);
});
app.patch('/api/usuarios/:id', ...permission('administrar'), async (req, res) => {
  const id = parseAssetId(req.params.id), rol = req.body?.rol;
  if (!id || !roles.includes(rol)) return res.sendStatus(400);
  await withOrganization(pool, req.session.userId, 'administrar', async (client, org) => {
    const target = await client.query('SELECT rol FROM miembros WHERE organizacion_id=$1 AND usuario_id=$2', [org,id]);
    if (!target.rowCount) fail(404, 'Usuario no disponible.');
    if (target.rows[0].rol === 'Administrador' && rol !== 'Administrador') {
      const admins = await client.query("SELECT count(*)::int AS n FROM miembros WHERE organizacion_id=$1 AND rol='Administrador'", [org]);
      if (admins.rows[0].n <= 1) fail(409, 'Debe quedar al menos un administrador.');
    }
    await client.query('UPDATE miembros SET rol=$3 WHERE organizacion_id=$1 AND usuario_id=$2', [org,id,rol]);
    await organizationEvent(client,org,req.session.userId,'cambio_rol','Usuario #' + id + ' · ' + target.rows[0].rol + ' → ' + rol);
  });
  res.sendStatus(204);
});
app.patch('/api/organizacion', ...permission('administrar'), async (req, res) => {
  const name = typeof req.body?.nombre === 'string' ? req.body.nombre.trim() : '';
  if (!name || name.length > 120) return res.sendStatus(400);
  await withOrganization(pool, req.session.userId, 'administrar', async (client, org) => {
    await client.query('UPDATE organizaciones SET nombre=$1 WHERE id=$2', [name,org]);
    await organizationEvent(client,org,req.session.userId,'configuracion','Nombre: ' + name);
  });
  res.sendStatus(204);
});

require('./labels').installLabels(app,pool,permission,config);
installLocationRoutes(app, pool, permission);
installImportRoutes(app, pool, permission, config.SESSION_SECRET);
installClassroomRoutes(app, pool, permission);
installOperationsRoutes(app, pool, permission);

app.get('/inventario', requireAuthentication, (request, response) => {
  response.sendFile(path.join(__dirname, 'views', 'inventario.html'));
});

app.post('/logout', (request, response, next) => {
  request.session.destroy((error) => {
    if (error) return next(error);
    response.clearCookie(sessionCookieName, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
    });
    return response.redirect('/login');
  });
});

app.use((error, request, response, next) => {
  if (error.type === 'entity.too.large') return response.status(413).json({error:request.path.startsWith('/api/lotes/')?'El CSV supera 500 KB.':'El archivo supera el límite de 100 KB.'});
  if (error.type === 'entity.parse.failed') return response.status(400).json({error:'El contenido JSON no es válido.'});
  if (error.status>=400 && error.status<500) return response.status(error.status).json({ error: error.message });
  if (error.constraint === 'espacio_libre_coherente') return response.status(400).json({error:'El espacio libre supera la capacidad total.'});
  if (error.constraint === 'estado_mantenimiento') return response.status(409).json({error:'Hay intervenciones que mantienen el equipo fuera de servicio.'});
  if (error.constraint === 'plazas_licencia') return response.status(409).json({error:'La operación supera el límite de plazas de la licencia.'});
  if (error.constraint === 'asignacion_licencia_activa') return response.status(409).json({error:'El equipo ya está asociado a esta licencia.'});
  if (error.constraint === 'puesto_exclusivo') return response.status(409).json({ error: 'El puesto ya está ocupado.' });
  if (['23503','23514'].includes(error.code)) return response.status(409).json({ error: 'Ubicación, puesto o anfitrión incompatible con la asignación.' });
  if (error.code === '23505' && error.constraint !== 'usuarios_email_key')
    return response.status(409).json({ error: 'Ya existe una ubicación o un código de inventario igual.' });
  if (error.code === '23505') return response.status(409).json({ error: 'El usuario ya existe.' });
  console.error(error.code || error.name);
  if (response.headersSent) return next(error);
  return response.status(500).send('Ha ocurrido un error. Inténtalo de nuevo más tarde.');
});

app.listen(config.PORT, process.env.LOCAL_ONLY === '1' ? '127.0.0.1' : '0.0.0.0', () => {
  console.log(`Inventario SysAdmin escuchando en el puerto ${config.PORT} (${config.NODE_ENV})`);
});