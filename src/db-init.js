const { Client } = require('pg');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');

async function initializeDatabase(databaseUrl = config.DATABASE_URL) {
  if (!databaseUrl) throw new Error('Falta DATABASE_URL');
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(75218001)');
    await client.query(`CREATE TABLE IF NOT EXISTS migraciones (
      nombre text PRIMARY KEY, checksum text NOT NULL, aplicada_en timestamptz NOT NULL DEFAULT now()
    )`);
    const directory = path.join(__dirname, 'migrations');
    for (const name of fs.readdirSync(directory).filter(n => /^\d+_.*\.sql$/.test(n)).sort()) {
      const sql = fs.readFileSync(path.join(directory, name), 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');
      const previous = await client.query('SELECT checksum FROM migraciones WHERE nombre=$1', [name]);
      if (previous.rowCount) {
        if (previous.rows[0].checksum !== checksum) throw new Error('Migración modificada: ' + name);
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO migraciones(nombre,checksum) VALUES ($1,$2)', [name, checksum]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { await client.end(); }
}
if (require.main === module) initializeDatabase().then(() => console.log('Migraciones aplicadas.')).catch(error => {
  console.error('Error de migración:', error.message);
  process.exitCode = 1;
});
module.exports = { initializeDatabase };
