const {Client}=require('pg');
const bcrypt=require('bcrypt');
const {randomBytes}=require('node:crypto');
const {initializeDatabase}=require('../src/db-init');
const {createOrganization}=require('../src/organization');

const accounts=[
  ['admin@demo.example.test','Administrador'],
  ['tecnico@demo.example.test','Tecnico'],
  ['lector@demo.example.test','Lector'],
];

function demoUrl() {
  const url=new URL(process.env.DEMO_DATABASE_URL || 'invalid:');
  if(process.env.NODE_ENV==='production' || !['postgres:','postgresql:'].includes(url.protocol) ||
     !['localhost','127.0.0.1','[::1]'].includes(url.hostname) || url.search || url.hash ||
     !/^\/inventario_demo(?:_[a-z0-9_]+)?$/.test(url.pathname))
    throw new Error('DEMO_DATABASE_URL debe apuntar a una base local nueva inventario_demo o inventario_demo_<sufijo>, fuera de producción.');
  return url;
}

async function seed(){
  const url=demoUrl();
  const database=url.pathname.slice(1);
  const adminUrl=new URL(url);
  adminUrl.pathname='/postgres';
  const password=process.env.DEMO_PASSWORD || randomBytes(18).toString('base64url');
  if([...password].length<8 || Buffer.byteLength(password)>72) throw new Error('La contraseña ficticia debe tener entre 8 y 72 bytes.');
  const hash=await bcrypt.hash(password,12);
  const admin=new Client(adminUrl.toString());
  await admin.connect();
  try {
    // PostgreSQL rejects an existing database; never open or modify that target.
    await admin.query('CREATE DATABASE '+database);
  } finally {await admin.end();}
  await initializeDatabase(url.toString());
  const db=new Client(url.toString());
  await db.connect();
  try {
    await db.query('BEGIN');
    const users=[];
    for(const [email] of accounts){
      const {rows}=await db.query('INSERT INTO usuarios(email,password_hash) VALUES ($1,$2) RETURNING id',[email,hash]);
      users.push(rows[0].id);
    }
    await createOrganization(db,users[0],'Centro ASIR · Demostración');
    const {rows:[membership]}=await db.query('SELECT organizacion_id FROM miembros WHERE usuario_id=$1',[users[0]]);
    const org=membership.organizacion_id;
    for(let i=1;i<accounts.length;i++){
      await db.query('INSERT INTO miembros(organizacion_id,usuario_id,rol) VALUES ($1,$2,$3)',[org,users[i],accounts[i][1]]);
    }
    await db.query("SELECT set_config('app.actor_id',$1,true)",[String(users[0])]);
    const rooms=['Aula 101 · ASIR preparada','Aula 102 · Ampliaciones','Aula 103 · Revisión pendiente'];
    const ids=[];
    for(let room=0;room<rooms.length;room++){
      const {rows:[location]}=await db.query("INSERT INTO ubicaciones(organizacion_id,edificio,planta,espacio,filas,columnas,primer_puesto) VALUES ($1,'Centro de demostración','1',$2,4,5,1) RETURNING id",[org,rooms[room]]);
      const assets=[];
      for(let seat=1;seat<=20;seat++){
        const upgrade=room===1 && seat<=8;
        const unknown=room===2 && seat>10;
        const windows=seat%2===0;
        const code='ASIR-'+(room+101)+'-'+String(seat).padStart(2,'0');
        const {rows:[asset]}=await db.query(`INSERT INTO activos
          (organizacion_id,usuario_id,nombre,tipo,sistema_operativo,estado,codigo_inventario,serie,direccion_ip,
          marca,modelo,procesador,ram_gb,almacenamiento_total_gb,almacenamiento_tipo,software,virtualizacion,
          ubicacion_id,puesto,responsable,entorno,fecha_compra,fin_garantia,verificado_en)
          VALUES ($1,$2,$3,$4,$5,'Activo',$3,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
            'Aula ASIR','Pruebas',CURRENT_DATE-365,CURRENT_DATE+$18::integer,CASE WHEN $19 THEN NULL ELSE now() END)
          RETURNING id`,[org,users[0],code,seat%5===0?'Portátil':'PC',windows?'Windows 11 Pro':'Ubuntu 24.04',
          'DEMO-SN-'+code,'192.0.2.'+(room*20+seat),windows?'Dell':'Lenovo',windows?'OptiPlex':'ThinkCentre',
          windows?'Intel Core i5':'AMD Ryzen 5',unknown?null:upgrade?8:16,
          unknown?null:room===1&&seat<=4?256:512,unknown?null:'SSD NVMe',
          unknown?null:'VirtualBox | 7.1\nFirefox | 128',unknown?null:'habilitada',
          location.id,seat,seat%3===0?10:seat%3===1?45:-7,unknown]);
        assets.push(asset.id);
      }
      ids.push(assets);
    }
    const {rows:[license]}=await db.query(`INSERT INTO licencias(organizacion_id,nombre,tipo,plazas,responsable_id,vencimiento,
      sin_caducidad,periodicidad,coste_estimado,coste_real) VALUES ($1,'Suite de oficina (ficticia)','Suscripción',30,$2,CURRENT_DATE+18,false,'Anual',300,280) RETURNING id`,[org,users[0]]);
    for(const asset of [...ids[0].slice(0,8),...ids[1].slice(0,8)]) await db.query('INSERT INTO asignaciones_licencia(organizacion_id,licencia_id,activo_id) VALUES ($1,$2,$3)',[org,license.id,asset]);
    for(const [name,service,days] of [['Portal de prácticas','HTTPS',7],['Intranet de aula','HTTPS',-3],['Repositorio de clase','HTTPS',60]]){
      await db.query("INSERT INTO certificados(organizacion_id,nombre,servicio,dominio,vencimiento) VALUES ($1,$2,$3,$4,CURRENT_DATE+$5::integer)",[org,name,service,'demo.example.test',days]);
    }
    for(const [asset,title,state,priority,blocked,cost] of [
      [ids[2][18],'Diagnóstico de alimentación','En curso','Urgente',true,null],
      [ids[2][19],'Sustituir ventilador','Pendiente','Alta',true,null],
      [ids[1][8],'Limpieza preventiva','Resuelta','Media',false,15.50],
    ]){
      await db.query(`INSERT INTO intervenciones(organizacion_id,activo_id,tecnico_id,titulo,estado,prioridad,clase,
        fuera_servicio,fecha,coste_estimado,coste_real) VALUES ($1,$2,$3,$4,$5,$6,'Avería',$7,CURRENT_DATE,30,$8)`,
        [org,asset,users[1],title,state,priority,blocked,cost]);
    }
    await db.query('COMMIT');
  } catch(error){await db.query('ROLLBACK');throw error;} finally {await db.end();}
  console.log('Demostración creada: '+database+' · 3 aulas · 60 equipos');
  for(const [email,role] of accounts) console.log(role+' · '+email);
  if(!process.env.DEMO_PASSWORD) console.log('Contraseña ficticia generada: '+password);
}
seed().catch(error=>{
  // Do not echo connection URLs or passwords on failure.
  console.error(error.code==='42P04'?'La base de demostración ya existe. Elige otro sufijo.':error.message);
  process.exitCode=1;
});
