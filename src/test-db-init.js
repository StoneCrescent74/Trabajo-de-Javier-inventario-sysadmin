const { Client } = require('pg');
const config = require('./config');
const { initializeDatabase } = require('./db-init');

function getDatabaseUrls() {
  const sourceUrl = config.DATABASE_URL;
  if (!sourceUrl) {
    throw new Error('Define DATABASE_URL para localizar el PostgreSQL local.');
  }

  const source = new URL(sourceUrl);
  const local = ['localhost', '127.0.0.1', '[::1]'];
  if (config.NODE_ENV === 'production' || !['postgres:', 'postgresql:'].includes(source.protocol)
      || !local.includes(source.hostname) || source.search || source.hash) {
    throw new Error('Las pruebas requieren PostgreSQL local sin parámetros y entorno no productivo.');
  }
  const testUrl = process.env.TEST_DATABASE_URL
    ? new URL(process.env.TEST_DATABASE_URL)
    : new URL(sourceUrl);
  if (!process.env.TEST_DATABASE_URL) testUrl.pathname = '/inventario_test';
  if (!['postgres:', 'postgresql:'].includes(testUrl.protocol) || testUrl.search || testUrl.hash
      || testUrl.protocol !== source.protocol || !local.includes(testUrl.hostname)) {
    throw new Error('La base de pruebas debe ser PostgreSQL local sin parámetros.');
  }
  const sourceDatabase = decodeURIComponent(source.pathname.slice(1));
  const testDatabase = decodeURIComponent(testUrl.pathname.slice(1));

  if (sourceDatabase === 'inventario_test') {
    throw new Error('DATABASE_URL debe apuntar a la base original, no a inventario_test.');
  }
  if (testDatabase !== 'inventario_test') {
    throw new Error('TEST_DATABASE_URL debe apuntar a la base inventario_test.');
  }
  if (
    testUrl.hostname !== source.hostname
    || testUrl.port !== source.port
    || testUrl.username !== source.username
    || testUrl.password !== source.password
  ) {
    throw new Error('TEST_DATABASE_URL debe usar el mismo PostgreSQL que DATABASE_URL.');
  }

  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  return { adminUrl: adminUrl.toString(), testUrl: testUrl.toString() };
}

async function createTestDatabase(adminUrl) {
  const client = new Client({ connectionString: adminUrl });

  try {
    await client.connect();
    const result = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      ['inventario_test'],
    );

    if (!result.rowCount) {
      await client.query('CREATE DATABASE inventario_test');
      console.log('Base de pruebas inventario_test creada.');
    } else {
      console.log('Base de pruebas inventario_test ya existe; se conservan sus datos.');
    }
  } finally {
    await client.end();
  }
}

async function main() {
  const { adminUrl, testUrl } = getDatabaseUrls();
  await createTestDatabase(adminUrl);
  await initializeDatabase(testUrl);
}

if (require.main === module) main().catch((error) => {
  console.error('No se pudo preparar inventario_test:', error.message);
  process.exitCode = 1;
});
module.exports = { getDatabaseUrls };
