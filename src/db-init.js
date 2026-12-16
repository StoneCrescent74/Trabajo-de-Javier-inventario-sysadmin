const { Client } = require('pg');
const config = require('./config');

async function initializeDatabase(databaseUrl = config.DATABASE_URL) {
  const client = new Client({ connectionString: databaseUrl });

  try {
    await client.connect();
    await client.query('SELECT 1');

    await client.query(`
      CREATE TABLE IF NOT EXISTS usuarios (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS "session" (
        sid VARCHAR NOT NULL COLLATE "default",
        sess JSON NOT NULL,
        expire TIMESTAMP(6) NOT NULL,
        CONSTRAINT "session_pkey" PRIMARY KEY (sid)
      )
    `);
    await client.query('CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" (expire)');

    await client.query(`
      CREATE TABLE IF NOT EXISTS activos (
        id SERIAL PRIMARY KEY,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
        nombre TEXT NOT NULL,
        tipo TEXT NOT NULL CHECK (tipo IN ('Servidor', 'Máquina virtual')),
        direccion_ip INET NOT NULL,
        sistema_operativo TEXT NOT NULL,
        estado TEXT NOT NULL CHECK (estado IN ('Activo', 'En mantenimiento', 'Baja'))
      )
    `);
    await client.query('CREATE INDEX IF NOT EXISTS idx_activos_usuario_id ON activos (usuario_id)');

    const sql = require('node:fs').readFileSync(__dirname + '/ampliacion.sql', 'utf8');
    await client.query(sql);

    console.log('Conexión a PostgreSQL correcta.');
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  initializeDatabase().catch((error) => {
    console.error('No se pudo inicializar la base de datos:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { initializeDatabase };