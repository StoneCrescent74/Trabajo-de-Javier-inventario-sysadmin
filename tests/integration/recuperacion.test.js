const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Client}=require('pg');
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {getDatabaseUrls}=require('../../src/test-db-init');
const {initializeDatabase}=require('../../src/db-init');

test('copia y restauración en bases nuevas',async()=>{
  const {adminUrl}=getDatabaseUrls();
  const base=new URL(adminUrl);
  const suffix=randomUUID().replaceAll('-','');
  const source='ensayo_origen_'+suffix,target='ensayo_destino_'+suffix;
  const admin=new Client(adminUrl);
  await admin.connect();
  try {await admin.query('CREATE DATABASE '+source);} finally {await admin.end();}
  base.pathname='/'+source;
  await initializeDatabase(base.toString());
  const src=new Client(base.toString());
  await src.connect();
  try {
    await src.query("INSERT INTO usuarios(email,password_hash) VALUES ('admin@example.test','hash-ficticio'),('otro@example.test','hash-ficticio')");
    await src.query("INSERT INTO organizaciones(nombre) VALUES ('Centro A'),('Centro B')");
    await src.query("INSERT INTO miembros(organizacion_id,usuario_id,rol) VALUES (1,1,'Administrador'),(2,2,'Administrador')");
    await src.query("SELECT set_config('app.actor_id','1',false)");
    await src.query("INSERT INTO activos(organizacion_id,usuario_id,nombre,tipo,sistema_operativo,estado) VALUES (1,1,'PC A','PC','Linux','Activo'),(2,2,'PC B','PC','Windows','Activo')");
    await src.query("INSERT INTO licencias(organizacion_id,nombre,tipo,plazas,sin_caducidad,periodicidad) VALUES (1,'Editor','Perpetua',1,true,'Único')");
    await src.query("INSERT INTO asignaciones_licencia(organizacion_id,licencia_id,activo_id) VALUES (1,1,1)");
    await src.query("INSERT INTO intervenciones(organizacion_id,activo_id,titulo,estado,prioridad,clase,fuera_servicio,fecha) VALUES (1,1,'Revisión','Resuelta','Alta','Avería',false,'2026-01-01')");
  } finally {await src.end();}
  await initializeDatabase(base.toString());
  const catalog=new Client(base.toString());await catalog.connect();
  try {
    const invalid=await catalog.query("SELECT conname FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated");
    assert.equal(invalid.rowCount,0);
    const indexes=await catalog.query("SELECT indexrelid FROM pg_index JOIN pg_class c ON c.oid=indexrelid WHERE c.relnamespace='public'::regnamespace AND NOT indisvalid");
    assert.equal(indexes.rowCount,0);
    const keys=await catalog.query("SELECT count(*)::int n FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype='f'");
    assert.ok(keys.rows[0].n>10);
  } finally {await catalog.end();}
  const env={...process.env,PGHOST:base.hostname,PGPORT:base.port||'5432',PGUSER:decodeURIComponent(base.username),
    PGPASSWORD:decodeURIComponent(base.password),PGDATABASE:source};
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'inventario-ensayo-'));
  const dump=execFileSync('bash',['scripts/copia.sh',dir],{env,encoding:'utf8'}).trim();
  execFileSync('bash',['scripts/restaurar.sh',dump,target],{env,stdio:'pipe'});
  assert.throws(()=>execFileSync('bash',['scripts/restaurar.sh',dump,target],{env,stdio:'pipe'}));
  async function snapshot(database){
    const url=new URL(base);url.pathname='/'+database;
    const db=new Client(url.toString());
    await db.connect();
    try {
      const tables=['usuarios','organizaciones','miembros','activos','historial','licencias','asignaciones_licencia','intervenciones','historial_operaciones','migraciones'];
      const result={};
      for(const table of tables) result[table]=(await db.query('SELECT to_jsonb(t) AS row FROM '+table+' t ORDER BY to_jsonb(t)::text')).rows;
      return result;
    } finally {await db.end();}
  }
  assert.deepEqual(await snapshot(target),await snapshot(source));
  const dest=new URL(base);dest.pathname='/'+target;
  const restored=new Client(dest.toString());await restored.connect();
  try {
    const inserted=await restored.query("INSERT INTO activos(organizacion_id,usuario_id,nombre,tipo,sistema_operativo,estado) VALUES (1,1,'Nuevo','PC','Linux','Activo') RETURNING id");
    assert.ok(inserted.rows[0].id>2);
    await assert.rejects(restored.query('INSERT INTO asignaciones_licencia(organizacion_id,licencia_id,activo_id) VALUES (2,1,2)'),e=>e.code==='23503');
  } finally {await restored.end();}
});
