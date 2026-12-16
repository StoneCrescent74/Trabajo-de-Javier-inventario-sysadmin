const express = require('express');
const path = require('node:path');
const bcrypt = require('bcrypt');
const { stringify } = require('csv-stringify/sync');
const session = require('express-session');
const connectPgSimple = require('connect-pg-simple');
const { Pool } = require('pg');
const config = require('./config');

const app = express();
const { countries, catalog } = require('./geografia');
const publicDirectory = path.join(__dirname, '..', 'public');
const sessionCookieName = 'inventario.sid';
const isProduction = config.NODE_ENV === 'production';
const { assetStatuses, validateAsset, extraFields } = require('./asset-validation');
const pool = new Pool({ connectionString: config.DATABASE_URL });
const PgSession = connectPgSimple(session);

if (!config.SESSION_SECRET) {
  throw new Error('Define SESSION_SECRET en el entorno antes de iniciar el servidor.');
}

if (isProduction) {
  app.set('trust proxy', 1);
}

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
    await pool.query(
      'INSERT INTO usuarios (email, password_hash) VALUES ($1, $2)',
      [email, passwordHash],
    );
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
  requestWasSuccessful: (req, res) => res.getHeader('location') === '/inventario',
  message: 'Demasiados intentos. Espera 15 minutos.',
});
app.post('/login', loginLimit, async (request, response, next) => {
  const email = typeof request.body.email === 'string'
    ? request.body.email.trim().toLowerCase()
    : '';
  const password = typeof request.body.password === 'string' ? request.body.password : '';

  try {
    const result = await pool.query(
      'SELECT id, password_hash FROM usuarios WHERE email = $1',
      [email],
    );
    const user = result.rows[0];

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return response.redirect('/login?error=invalid');
    }

    request.session.regenerate((error) => {
      if (error) return next(error);

      request.session.userId = user.id;
      request.session.save((saveError) => {
        if (saveError) return next(saveError);
        return response.redirect('/inventario');
      });
    });
  } catch (error) {
    return next(error);
  }
});

function requireAuthentication(request, response, next) {
  response.set('Cache-Control', 'private, no-store');
  if (!request.session.userId) {
    return response.redirect('/login');
  }
  return next();
}

function parseAssetId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function escapeFormulaAfterWhitespace(value) {
  if (value instanceof Date) return value.toISOString();
  return /^\s+[=+\-@＝＋－＠]/u.test(value) ? `'${value}` : value;
}

app.get('/api/paises', requireAuthentication, (req, res) => res.json(countries));
app.get('/api/paises/:codigo', requireAuthentication, (req, res) => {
  res.json(catalog.get(req.params.codigo) || []);
});

app.get('/api/activos', requireAuthentication, async (request, response) => {
  const requestedStatus = request.query.estado;
  const estado = requestedStatus && requestedStatus !== 'Todos' ? requestedStatus : null;

  if (estado && !assetStatuses.includes(estado)) {
    return response.status(400).json({ error: 'El estado solicitado no es válido.' });
  }

  const result = await pool.query(
    `SELECT id, nombre, tipo, host(direccion_ip) AS direccion_ip, sistema_operativo, estado,
            marca, modelo, serie, procesador, ram_gb, gpu, almacenamiento, software, edificio, planta, espacio, pais, region, localidad,
            COALESCE(creado_en, (SELECT fecha FROM historial h WHERE h.activo_id=activos.id
              AND h.antes IS NULL ORDER BY h.id LIMIT 1)) AS creado_en,
            COALESCE(modificado_en, (SELECT fecha FROM historial h WHERE h.activo_id=activos.id
              AND (h.despues - 'verificado_en') IS DISTINCT FROM (h.antes - 'verificado_en')
              ORDER BY h.id DESC LIMIT 1)) AS modificado_en, verificado_en
     FROM activos
     WHERE NOT archivado AND usuario_id = $1 AND ($2::text IS NULL OR estado = $2)
     ORDER BY id DESC`,
    [request.session.userId, estado],
  );
  return response.json(result.rows);
});

app.get('/api/activos/exportar', requireAuthentication, async (request, response) => {
  const columns = ['nombre', 'tipo', 'ip', 'sistema_operativo', 'estado', ...extraFields, 'id', 'creado_en', 'modificado_en', 'verificado_en'];
  const result = await pool.query(
    `SELECT nombre, tipo, host(direccion_ip) AS ip, id, sistema_operativo, estado,
            marca, modelo, serie, procesador, ram_gb, gpu, almacenamiento, software, edificio, planta, espacio, pais, region, localidad,
            COALESCE(creado_en, (SELECT fecha FROM historial h WHERE h.activo_id=activos.id
              AND h.antes IS NULL ORDER BY h.id LIMIT 1)) AS creado_en,
            COALESCE(modificado_en, (SELECT fecha FROM historial h WHERE h.activo_id=activos.id
              AND (h.despues - 'verificado_en') IS DISTINCT FROM (h.antes - 'verificado_en')
              ORDER BY h.id DESC LIMIT 1)) AS modificado_en, verificado_en
     FROM activos
     WHERE NOT archivado AND usuario_id = $1
     ORDER BY id DESC`,
    [request.session.userId],
  );
  const rows = result.rows.map((asset) => Object.fromEntries(
    columns.map((column) => [column, escapeFormulaAfterWhitespace(asset[column])]),
  ));
  const csv = stringify(rows, {
    header: true, bom: true,
    columns,
    escape_formulas: true,
  });

  response.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="inventario.csv"',
  });
  return response.send(csv);
});

app.post('/api/activos', requireAuthentication, async (request, response) => {
  const asset = validateAsset(request.body);
  if (!asset) {
    return response.status(400).json({ error: 'Comprueba la IP, la RAM (entero positivo) y el formato programa | versión.' });
  }

  const result = await pool.query(
    `INSERT INTO activos (usuario_id, nombre, tipo, direccion_ip, sistema_operativo, estado,
       marca, modelo, serie, procesador, ram_gb, gpu, almacenamiento, software, edificio, planta, espacio, pais, region, localidad)
     VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, ''), NULLIF($8, ''), NULLIF($9, ''), NULLIF($10, ''), NULLIF($11, '')::integer, NULLIF($12, ''), NULLIF($13, ''), NULLIF($14, ''), NULLIF($15, ''), NULLIF($16, ''), NULLIF($17, ''), NULLIF($18, ''), NULLIF($19, ''), NULLIF($20, ''))
    RETURNING id, nombre, tipo, host(direccion_ip) AS direccion_ip, sistema_operativo, estado,
      marca, modelo, serie, procesador, ram_gb, gpu, almacenamiento, software, edificio, planta, espacio, pais, region, localidad`,
    [
      request.session.userId,
      asset.nombre,
      asset.tipo,
      asset.direccion_ip || null,
      asset.sistema_operativo,
      asset.estado,
      ...extraFields.map(key => asset[key] ?? null),
    ],
  );
  return response.status(201).json(result.rows[0]);
});

app.put('/api/activos/:id', requireAuthentication, async (request, response) => {
  const id = parseAssetId(request.params.id);
  const asset = validateAsset(request.body);
  if (!id) {
    return response.status(400).json({ error: 'El identificador no es válido.' });
  }
  if (!asset) {
    return response.status(400).json({ error: 'Comprueba la IP, la RAM (entero positivo) y el formato programa | versión.' });
  }

  const result = await pool.query(
    `UPDATE activos
     SET nombre = $1, tipo = $2, direccion_ip = $3, sistema_operativo = $4, estado = $5,
         marca = CASE WHEN $8::text IS NULL THEN marca ELSE NULLIF($8, '') END,
         modelo = CASE WHEN $9::text IS NULL THEN modelo ELSE NULLIF($9, '') END,
         serie = CASE WHEN $10::text IS NULL THEN serie ELSE NULLIF($10, '') END,
         procesador = CASE WHEN $11::text IS NULL THEN procesador ELSE NULLIF($11, '') END,
         ram_gb = CASE WHEN $12::text IS NULL THEN ram_gb ELSE NULLIF($12, '')::integer END,
         gpu = CASE WHEN $13::text IS NULL THEN gpu ELSE NULLIF($13, '') END,
         almacenamiento = CASE WHEN $14::text IS NULL THEN almacenamiento ELSE NULLIF($14, '') END,
         software = CASE WHEN $15::text IS NULL THEN software ELSE NULLIF($15, '') END,
         edificio = CASE WHEN $16::text IS NULL THEN edificio ELSE NULLIF($16, '') END,
         planta = CASE WHEN $17::text IS NULL THEN planta ELSE NULLIF($17, '') END,
         espacio = CASE WHEN $18::text IS NULL THEN espacio ELSE NULLIF($18, '') END,
         pais = CASE WHEN $19::text IS NULL THEN pais ELSE NULLIF($19, '') END,
         region = CASE WHEN $20::text IS NULL THEN region ELSE NULLIF($20, '') END,
         localidad = CASE WHEN $21::text IS NULL THEN localidad ELSE NULLIF($21, '') END
     WHERE NOT archivado AND id = $6 AND usuario_id = $7
    RETURNING id, nombre, tipo, host(direccion_ip) AS direccion_ip, sistema_operativo, estado,
      marca, modelo, serie, procesador, ram_gb, gpu, almacenamiento, software, edificio, planta, espacio, pais, region, localidad`,
    [
      asset.nombre,
      asset.tipo,
      asset.direccion_ip || null,
      asset.sistema_operativo,
      asset.estado,
      id,
      request.session.userId,
      ...extraFields.map(key => asset[key] ?? null),
    ],
  );
  if (!result.rowCount) {
    return response.status(404).json({ error: 'No se encontró el equipo.' });
  }
  return response.json(result.rows[0]);
});

app.get('/api/activos/:id/historial', requireAuthentication, async (request, response) => {
  const id = parseAssetId(request.params.id);
  if (!id) return response.sendStatus(400);
  const result = await pool.query(
    `SELECT h.fecha, h.antes, h.despues
     FROM historial h JOIN activos a ON a.id = h.activo_id
     WHERE a.id = $1 AND a.usuario_id = $2 ORDER BY h.id DESC`,
    [id, request.session.userId],
  );
  return response.json(result.rows);
});

app.get('/api/archivados', requireAuthentication, async (req, res) => {
  const result = await pool.query(
    'SELECT id, nombre, serie FROM activos WHERE usuario_id=$1 AND archivado ORDER BY id DESC',
    [req.session.userId]);
  res.json(result.rows);
});

function changeAsset(sql) {
  return async (req, res) => {
    const id = parseAssetId(req.params.id);
    if (!id) return res.sendStatus(400);
    const result = await pool.query(sql, [id, req.session.userId]);
    if (!result.rowCount) return res.status(404).json({ error: 'Equipo no disponible.' });
    res.sendStatus(204);
  };
}
app.post('/api/activos/:id/verificar', requireAuthentication, changeAsset(
  'UPDATE activos SET verificado_en=clock_timestamp() WHERE id=$1 AND usuario_id=$2 AND NOT archivado'));
app.post('/api/activos/:id/restaurar', requireAuthentication, changeAsset(
  'UPDATE activos SET archivado=false WHERE id=$1 AND usuario_id=$2 AND archivado'));

app.delete('/api/activos/:id', requireAuthentication, async (request, response) => {
  const id = parseAssetId(request.params.id);
  if (!id) {
    return response.status(400).json({ error: 'El identificador no es válido.' });
  }

  const result = await pool.query(
    'UPDATE activos SET archivado = true WHERE NOT archivado AND id = $1 AND usuario_id = $2 RETURNING id',
    [id, request.session.userId],
  );
  if (!result.rowCount) {
    return response.status(404).json({ error: 'No se encontró el equipo.' });
  }
  return response.status(204).end();
});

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
  console.error(error);
  if (response.headersSent) return next(error);
  return response.status(500).send('Ha ocurrido un error. Inténtalo de nuevo más tarde.');
});

app.listen(config.PORT, '0.0.0.0', () => {
  console.log(`Inventario SysAdmin escuchando en el puerto ${config.PORT} (${config.NODE_ENV})`);
});