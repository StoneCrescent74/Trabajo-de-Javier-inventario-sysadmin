const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const { getDatabaseUrls } = require('../../src/test-db-init');
const { initializeDatabase } = require('../../src/db-init');

// Solo crea bases nuevas en el servidor local validado. Nunca borra bases existentes.
test('migración y permisos de organización', async t => {
  const { adminUrl } = getDatabaseUrls();
  const admin = new Client({connectionString:adminUrl});
  await admin.connect();
  const urls = [];
  try {
    for (let i=0; i<2; i++) {
      const name = 'fase1_' + randomUUID().replaceAll('-','');
      await admin.query('CREATE DATABASE ' + name);
      const url = new URL(adminUrl); url.pathname = '/' + name; urls.push(url.toString());
    }
  } finally { await admin.end(); }
  const legacy = new Client({connectionString:urls[1]});
  await legacy.connect();
  try {
    await legacy.query(fs.readFileSync(require.resolve('../../src/migrations/001_base.sql'),'utf8'));
    await legacy.query("INSERT INTO usuarios(email,password_hash) VALUES ('anterior@example.test','hash-antiguo')");
    await legacy.query("INSERT INTO activos(usuario_id,nombre,tipo,direccion_ip,sistema_operativo,estado) VALUES (1,'Anterior','PC','192.0.2.1','Linux','Activo')");
    await legacy.query("UPDATE activos SET edificio='Norte',espacio='Aula 101' WHERE id=1");
    await legacy.query('UPDATE activos SET verificado_en=now() WHERE id=1');
  } finally { await legacy.end(); }
  for (const url of urls) { await initializeDatabase(url); await initializeDatabase(url); }
  const check = new Client({connectionString:urls[1]});
  await check.connect();
  try {
    const row = (await check.query(`SELECT a.nombre,a.organizacion_id,a.verificado_en,m.rol
      FROM activos a JOIN miembros m ON m.usuario_id=a.usuario_id`)).rows[0];
    assert.equal(row.nombre,'Anterior'); assert.equal(row.rol,'Administrador');
    assert.ok(row.organizacion_id); assert.ok(row.verificado_en);
    assert.equal((await check.query('SELECT count(*)::int n FROM historial')).rows[0].n,3);
    const location = await check.query('SELECT u.espacio,a.puesto FROM ubicaciones u JOIN activos a ON a.ubicacion_id=u.id WHERE a.id=1');
    assert.deepEqual(location.rows,[{espacio:'Aula 101',puesto:null}]);
  } finally { await check.end(); }

  const port = 3109, origin = 'http://127.0.0.1:' + port;
  const server = spawn(process.execPath,['src/server.js'], {env:{...process.env, DATABASE_URL:urls[0],
    NODE_ENV:'test', PORT:String(port), SESSION_SECRET:'integration-secret-12345678901234567890'}, stdio:['ignore','pipe','pipe']});
  let stderr=''; server.stderr.on('data', d => { stderr += d; });
  t.after(() => server.kill());
  await new Promise((resolve,reject) => {
    const timeout=setTimeout(()=>reject(new Error('Servidor no iniciado: '+stderr)),10000);
    server.stdout.once('data',()=>{clearTimeout(timeout);resolve();});
    server.once('exit',code=>{clearTimeout(timeout);reject(new Error('Servidor terminó '+code+': '+stderr));});
  });
  async function request(path, method='GET', body, cookie) {
    return fetch(origin+path,{method,redirect:'manual',headers:{Origin:origin,
      ...(body ? {'content-type':'application/json'} : {}), ...(cookie ? {cookie} : {})},
      body:body ? JSON.stringify(body) : undefined});
  }
  async function account(email) {
    const password='Prueba-segura-123';
    assert.equal((await request('/registro','POST',{email,password})).status,302);
    const login=await request('/login','POST',{email,password});
    assert.equal(login.status,302);
    return login.headers.get('set-cookie').split(';')[0];
  }
  const adminA=await account('admina@example.test'), adminB=await account('adminb@example.test');
  assert.equal((await request('/api/usuarios','POST',{email:'lector@example.test',password:'Prueba-segura-123',rol:'Lector'},adminA)).status,201);
  assert.equal((await request('/api/usuarios','POST',{email:'tecnico@example.test',password:'Prueba-segura-123',rol:'Tecnico'},adminA)).status,201);
  const techLogin=await request('/login','POST',{email:'tecnico@example.test',password:'Prueba-segura-123'});
  const technician=techLogin.headers.get('set-cookie').split(';')[0];
  const login=await request('/login','POST',{email:'lector@example.test',password:'Prueba-segura-123'});
  const reader=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('/api/usuarios','GET',null,reader)).status,403);
  const asset={nombre:'PC 1',tipo:'PC',direccion_ip:'192.0.2.10',sistema_operativo:'Linux',estado:'Activo',
    entorno:'Pruebas',fecha_compra:'2026-01-01',fin_garantia:'2028-01-01'};
  const created=await request('/api/activos','POST',asset,adminA);
  assert.equal(created.status,201);
  const row=await created.json();
  assert.equal((await request('/api/activos/exportar','GET',null,reader)).status,200);
  assert.equal((await request('/api/activos','POST',{...asset,nombre:'Técnico',direccion_ip:'192.0.2.11'},technician)).status,201);
  assert.equal((await request('/api/activos/'+row.id,'DELETE',null,technician)).status,403);
  assert.equal((await request('/api/auditoria','GET',null,technician)).status,403);
  assert.equal((await (await request('/api/activos','GET',null,reader)).json()).length,2);
  assert.equal((await (await request('/api/activos','GET',null,adminB)).json()).length,0);
  for(const member of [adminA,technician,reader]) {
    const panel=await (await request('/api/panel','GET',null,member)).json();
    assert.equal(panel.total,2);
    assert.ok(panel.events.length>=2);
    assert.ok(panel.events.every(e=>e.entidad==='equipos' && !e.autor && !e.antes && !e.despues));
  }
  const emptyPanel=await (await request('/api/panel','GET',null,adminB)).json();
  assert.equal(emptyPanel.total,0);
  assert.deepEqual(emptyPanel.events,[]);
  assert.equal((await request('/api/activos','POST',asset,reader)).status,403);
  assert.equal((await request('/api/activos/'+row.id,'DELETE',null,reader)).status,403);
  assert.equal((await request('/api/activos/'+row.id,'PUT',{...asset,version:row.version},adminB)).status,404);
  assert.equal((await request('/api/activos/'+row.id,'PUT',{...asset,nombre:'PC 2',version:row.version},adminA)).status,200);
  assert.equal((await request('/api/activos/'+row.id,'PUT',{...asset,version:row.version},adminA)).status,409);
  assert.equal((await request('/api/activos','POST',{...asset,nombre:'PC 2'},adminA)).status,409);
  assert.equal((await request('/api/activos','POST',{...asset,nombre:'Otro',fin_garantia:'2025-01-01'},adminA)).status,400);
  const members=await (await request('/api/usuarios','GET',null,adminA)).json();
  const adminId=members.find(m=>m.rol==='Administrador').id;
  assert.equal((await request('/api/usuarios/'+adminId,'PATCH',{rol:'Lector'},adminA)).status,409);
  const roomData = { edificio:'Sede', espacio:'A101', filas:2, columnas:2, primer_puesto:10 };
  const makeRoom = async (data, cookie=adminA) => {
    const response = await request('/api/ubicaciones','POST',data,cookie);
    assert.equal(response.status,201);
    return response.json();
  };
  const firstRoom = await makeRoom(roomData);
  const secondRoom = await makeRoom({...roomData, espacio:'A102'});
  const foreignRoom = await makeRoom(roomData,adminB);
  const updateRoom = await request('/api/ubicaciones/'+firstRoom.id,'PUT',{...roomData,espacio:'Aula 101'},adminA);
  assert.equal(updateRoom.status,200);
  const list = () => request('/api/activos','GET',null,adminA).then(response => response.json());
  const byName = name => list().then(rows => rows.find(a => a.nombre === name));
  const move = (body, cookie=technician, preview=false) => request('/api/traslados'+(preview ? '/previsualizar' : ''),'POST',body,cookie);
  const to = (asset, room, slot) => ({id:asset.id,version:asset.version,ubicacion_id:room.id,puesto:slot});
  const pc = await byName('PC 2');
  const techPc = await byName('Técnico');
  assert.equal((await move({equipos:[to(pc,firstRoom,1)]},reader)).status,403);
  assert.equal((await move({equipos:[to(pc,foreignRoom,1)]})).status,409);
  assert.equal((await move({equipos:[to(pc,firstRoom,1)]},technician,true)).status,200);
  assert.equal((await byName('PC 2')).ubicacion_id,null);
  const concurrent = await Promise.all([move({equipos:[to(pc,firstRoom,1)]}),move({equipos:[to(techPc,firstRoom,1)]})]);
  assert.deepEqual(concurrent.map(response => response.status).sort(),[200,409]);
  const assets = await list();
  const winner = assets.find(a => a.puesto === 1);
  const loser = assets.find(a => a.puesto === null);
  const bulk = { motivo:'Reubicar equipos', equipos:[to(winner,secondRoom,2),to(loser,firstRoom,1)] };
  assert.equal((await move(bulk,technician,true)).status,200);
  assert.equal((await byName(winner.nombre)).ubicacion_id,firstRoom.id);
  assert.equal((await move(bulk)).status,200);
  const moved = await byName(winner.nombre);
  assert.equal(moved.id,winner.id);
  assert.equal(moved.ubicacion_id,secondRoom.id);
  assert.equal((await byName(loser.nombre)).puesto,1);
  const history = await request('/api/activos/'+winner.id+'/historial','GET',null,adminA).then(response=>response.json());
  assert.equal(history[0].accion,'traslado');
  assert.ok(history[0].autor_id);
  assert.equal(history[0].traslado.motivo,'Reubicar equipos');
  assert.equal(history[0].traslado.origen.numero,10);
  assert.equal(history[0].traslado.destino.numero,11);
  const rejected = await move({equipos:[to(moved,firstRoom,2),to(await byName(loser.nombre),firstRoom,2)]});
  assert.equal(rejected.status,409);
  assert.equal((await byName(winner.nombre)).ubicacion_id,secondRoom.id);
  const shrink = await request('/api/ubicaciones/'+secondRoom.id,'PUT',{...roomData,espacio:'A102',filas:1,columnas:1},adminA);
  assert.equal(shrink.status,409);
  const virtual = await request('/api/activos','POST',{...asset,nombre:'VM',tipo:'Máquina virtual',direccion_ip:''},technician).then(response=>response.json());
  assert.equal((await move({equipos:[to(virtual,firstRoom,2)]})).status,409);
  const host = await request('/api/activos','POST',{...asset,nombre:'Host',tipo:'Servidor',direccion_ip:''},technician).then(response=>response.json());
  assert.equal((await move({equipos:[{...to(virtual,firstRoom,null),anfitrion_id:host.id}]})).status,200);
  assert.equal((await byName('VM')).anfitrion_id,host.id);
  const criteria = {puestos:20,dias:90,ram:16,total:512,libre:0,tipo:'',virtualizacion:'',
    programas:[{nombre:'VirtualBox',minima:'7.10'}]};
  const profile = await request('/api/perfiles-preparacion','POST',{nombre:'ASIR',requisitos:criteria},technician);
  assert.equal(profile.status,201);
  const saved = await profile.json();
  assert.equal((await request('/api/perfiles-preparacion/'+saved.id,'PUT',{nombre:'ASIR actualizado',requisitos:criteria},technician)).status,200);
  assert.equal((await request('/api/perfiles-preparacion','POST',{nombre:'Otro',requisitos:criteria},reader)).status,403);
  assert.equal((await request('/api/perfiles-preparacion/'+saved.id,'PUT',{nombre:'Ajeno',requisitos:criteria},adminB)).status,404);
  assert.deepEqual(await request('/api/perfiles-preparacion','GET',null,adminB).then(r=>r.json()),[]);
  assert.equal((await request('/api/perfiles-preparacion','GET',null,reader).then(r=>r.json()))[0].nombre,'ASIR actualizado');
  const results = await request('/api/comparacion','POST',criteria,reader).then(r=>r.json());
  assert.ok(results.aulas.some(room=>room.id===firstRoom.id));
  assert.ok(results.aulas.every(room=>room.id!==foreignRoom.id));
  const csv = await request('/api/comparacion/exportar','POST',criteria,reader);
  assert.equal(csv.status,200);
  assert.match(csv.headers.get('content-type'),/text\/csv/);
  const content = await csv.text();
  assert.match(content,/Aula 101/);
  assert.match(content,/Capacidad total sin registrar/);
  assert.match(content,/VirtualBox >= 7.10/);
  assert.doesNotMatch(await request('/api/comparacion/exportar','POST',criteria,adminB).then(r=>r.text()),/Aula 101/);
  const ops = (path, method, data, cookie=adminA) => request('/api/operaciones'+path,method,data,cookie);
  const work = {activo_id:winner.id,tecnico_id:members.find(m=>m.rol==='Tecnico').id,titulo:'Diagnóstico',
    descripcion:'Comprobar ventilación',estado:'Pendiente',prioridad:'Alta',clase:'Avería',fuera_servicio:true,
    fecha:'2026-12-17',coste_estimado:'0.00',coste_real:null};
  const getWork = async (data, cookie=technician) => {
    const response=await ops('/intervenciones','POST',data,cookie);
    assert.equal(response.status,201);
    return response.json();
  };
  assert.equal((await ops('/intervenciones','POST',work,reader)).status,403);
  assert.equal((await ops('/intervenciones','POST',{...work,tecnico_id:null},adminB)).status,404);
  assert.equal((await ops('/intervenciones','POST',{...work,tecnico_id:adminId+1},adminA)).status,404);
  const one=await getWork(work);
  const two=await getWork({...work,titulo:'Reparación adicional',estado:'En espera',coste_real:'25.35'});
  assert.equal((await byName(winner.nombre)).estado,'En mantenimiento');
  const currentAsset=await byName(winner.nombre);
  assert.equal((await request('/api/activos/'+winner.id,'PUT',{...asset,nombre:winner.nombre,
    direccion_ip:currentAsset.direccion_ip,version:currentAsset.version,estado:'Activo'},adminA)).status,409);
  assert.equal((await ops('/intervenciones/'+one.id,'PUT',{...work,estado:'En curso'},technician)).status,200);
  assert.equal((await ops('/intervenciones/'+one.id,'PUT',{...work,estado:'Resuelta'},technician)).status,200);
  assert.equal((await byName(winner.nombre)).estado,'En mantenimiento');
  assert.equal((await ops('/intervenciones/'+two.id,'PUT',{...work,titulo:'Reparación adicional',estado:'Resuelta',coste_real:'25.35'},technician)).status,200);
  assert.equal((await byName(winner.nombre)).estado,'Activo');
  const repairs=await ops('/historial/intervenciones/'+one.id,'GET',null,reader).then(r=>r.json());
  assert.deepEqual(repairs.map(event=>event.despues.estado),['Resuelta','En curso','Pendiente']);
  assert.ok(repairs.every(event=>event.autor==='tecnico@example.test'));
  const three=await getWork({...work,activo_id:loser.id,titulo:'Caso baja'});
  const otherAsset=await byName(loser.nombre);
  const update=await request('/api/activos/'+loser.id,'PUT',{...asset,nombre:loser.nombre,
    direccion_ip:otherAsset.direccion_ip,version:otherAsset.version,estado:'Baja'},adminA);
  assert.equal(update.status,200);
  assert.equal((await ops('/intervenciones/'+three.id,'PUT',{...work,activo_id:loser.id,titulo:'Caso baja',estado:'Cancelada'},technician)).status,200);
  assert.equal((await byName(loser.nombre)).estado,'Baja');

  const license={nombre:'Herramienta compartida',tipo:'Suscripción',plazas:2,responsable_id:adminId,
    vencimiento:'2026-12-20',sin_caducidad:false,periodicidad:'Mensual',coste_real:'10.01',coste_estimado:'0.00'};
  assert.equal((await ops('/licencias','POST',license,technician)).status,403);
  const licensed=await ops('/licencias','POST',license).then(r=>r.json());
  const licensePath='/licencias/'+licensed.id;
  const assign=(active,cookie=adminA)=>ops(licensePath+'/asignaciones','POST',{activo_id:active},cookie);
  assert.equal((await assign(winner.id)).status,201);
  assert.equal((await assign(winner.id)).status,409);
  assert.equal((await assign(loser.id)).status,201);
  assert.equal((await assign(host.id)).status,409);
  assert.equal((await assign(winner.id,adminB)).status,404);
  assert.equal((await ops(licensePath,'PUT',{...license,plazas:1})).status,409);
  const before=await ops('','GET',null,reader).then(r=>r.json());
  assert.equal(before.licencias[0].asignadas,2);
  assert.equal(before.licencias[0].costes.real_anual,'120.12');
  assert.deepEqual(before.licencias[0].costes.distribucion.map(d=>d.real_mensual),['5.01','5.00']);
  assert.equal(before.activos.find(a=>a.id===winner.id).mantenimiento_real,'25.35');
  assert.equal(before.activos.find(a=>a.id===winner.id).averias,2);
  assert.equal((await ops(licensePath+'/liberaciones','POST',{activo_id:loser.id})).status,200);
  assert.equal((await assign(host.id)).status,201);
  assert.equal((await ops(licensePath+'/renovaciones','POST',{vencimiento:'2027-12-20'})).status,200);
  const licenseHistory=await ops('/historial/licencias/'+licensed.id,'GET',null,reader).then(r=>r.json());
  assert.equal(licenseHistory[0].accion,'renovación');
  assert.equal(licenseHistory[0].antes.vencimiento,'2026-12-20');
  assert.ok(licenseHistory.some(h=>h.accion==='liberación'));
  const permanent=await ops('/licencias','POST',{...license,nombre:'Perpetua',tipo:'Perpetua',periodicidad:'Único',
    coste_real:null,sin_caducidad:true,vencimiento:null});
  assert.equal(permanent.status,201);
  const unknown=await ops('/licencias','POST',{...license,nombre:'Fecha por confirmar',vencimiento:null});
  assert.equal(unknown.status,201);

  const cert=await ops('/certificados','POST',{nombre:'Certificado de prueba',dominio:'interno.example',activo_id:winner.id,
    vencimiento:'2026-12-16'}).then(r=>r.json());
  assert.equal((await ops('/certificados/'+cert.id+'/renovaciones','POST',{vencimiento:'2027-12-16'})).status,200);
  assert.equal((await ops('/certificados','POST',{nombre:'Ajeno',activo_id:winner.id},adminB)).status,404);
  const certHistory=await ops('/historial/certificados/'+cert.id,'GET',null,reader).then(r=>r.json());
  assert.equal(certHistory[0].antes.vencimiento,'2026-12-16');
  assert.equal(certHistory[0].accion,'renovación');
  assert.equal((await ops('/garantias/'+winner.id,'PUT',{vencimiento:'2026-01-02',sin_caducidad:false})).status,200);
  assert.equal((await ops('/adquisiciones/'+winner.id,'PUT',{coste_estimado:'0',coste_real:null})).status,200);
  const notices=await ops('/avisos','GET',null,reader).then(r=>r.json());
  assert.ok(notices.avisos.some(row=>row.tipo==='Garantía' && row.id===winner.id && row.estado==='Caducado'));
  assert.ok(notices.avisos.some(row=>row.nombre==='Perpetua' && row.estado==='Sin caducidad'));
  assert.ok(notices.avisos.some(row=>row.nombre==='Fecha por confirmar' && row.estado==='Fecha desconocida'));
  assert.equal((await ops('/garantias/'+winner.id+'/renovaciones','POST',{vencimiento:'2028-01-02',sin_caducidad:false})).status,200);
  const warrantyHistory=await ops('/historial/garantias/'+winner.id,'GET',null,reader).then(r=>r.json());
  assert.equal(warrantyHistory[0].antes.vencimiento,'2026-01-02');
  const isolated=await ops('','GET',null,adminB).then(r=>r.json());
  assert.equal(isolated.licencias.length+isolated.intervenciones.length+isolated.certificados.length,0);
  assert.deepEqual(await ops('/historial/intervenciones/'+one.id,'GET',null,adminB).then(r=>r.json()),[]);
  const parseReport = source => require('papaparse').parse(source,{header:true,delimiter:';',skipEmptyLines:true}).data;
  async function preview(raw, cookie=technician, target) {
    return fetch(origin+'/api/importaciones/equipo/previsualizar'+(target ? '?activo='+target : ''),{
      method:'POST',headers:{Origin:origin,'content-type':'application/octet-stream',cookie},body:raw,
    });
  }
  const confirm=(token,campos,cookie=technician)=>request('/api/importaciones/equipo/confirmar','POST',{token,campos},cookie);
  assert.equal((await preview('{')).status,400);
  assert.equal((await preview('{"nombre":"PC"}')).status,400);
  assert.equal((await preview(' '.repeat(100001))).status,413);
  const oldFixture={nombre:'PC de inventario',tipo:'PC',estado:'Activo',sistema_operativo:'Windows 11',
    serie:'SERIE-WIN-0100',codigo_inventario:'PC-0100',ram_gb:8,almacenamiento_total_gb:256,
    responsable:'Ana',espacio:'Aula de importación',proveedor:'Proveedor escolar',fin_garantia:'2028-01-02'};
  const old=await request('/api/activos','POST',oldFixture,adminA).then(r=>r.json());
  const win=JSON.stringify({tipo:'PC',nombre:'PC-RECOLECTOR',sistema_operativo:'Windows 11',
    serie:'SERIE-WIN-0100',ram_gb:16,almacenamiento_total_gb:512,marca:'Acer',gpu:null});
  assert.equal((await preview(win,reader)).status,403);
  const foreign=await preview(win,adminB).then(r=>r.json());
  assert.deepEqual(foreign.coincidencias,[]);
  assert.equal((await preview(win,adminB,old.id)).status,404);
  const reviewed=await preview('\uFEFF'+win).then(r=>r.json());
  assert.equal(reviewed.activo.id,old.id);
  assert.equal((await confirm(reviewed.token,['ram_gb'],adminB)).status,403);
  assert.equal((await confirm(reviewed.token,['responsable'])).status,400);
  assert.equal((await confirm(reviewed.token,['ram_gb','almacenamiento_total_gb'])).status,200);
  assert.equal((await confirm(reviewed.token,['marca'])).status,409);
  const imported=await byName(oldFixture.nombre);
  assert.equal(imported.id,old.id);
  assert.equal(imported.ram_gb,16);
  assert.equal(imported.almacenamiento_total_gb,512);
  assert.equal(imported.espacio,oldFixture.espacio);
  assert.equal(imported.responsable,'Ana');
  assert.equal(imported.proveedor,oldFixture.proveedor);
  assert.equal(imported.fin_garantia,oldFixture.fin_garantia);
  assert.equal(imported.marca,null);
  const unchanged=await preview(JSON.stringify({...JSON.parse(win),nombre:oldFixture.nombre,marca:null})).then(r=>r.json());
  assert.equal((await confirm(unchanged.token,[]).then(r=>r.json())).cambios,0);
  assert.equal((await byName(oldFixture.nombre)).version,imported.version);
  const importHistory=await request('/api/activos/'+old.id+'/historial','GET',null,reader).then(r=>r.json());
  assert.equal(importHistory[0].accion,'importacion_json');
  assert.equal(importHistory[0].autor_id,work.tecnico_id);
  const linux={nombre:'PC Linux',tipo:'PC',serie:'System Serial Number',ram_gb:8,
    sistema_operativo:'Linux',almacenamiento_total_gb:256};
  const linuxReview=await preview(JSON.stringify(linux)).then(r=>r.json());
  assert.deepEqual(linuxReview.coincidencias,[]);
  assert.equal(linuxReview.borrador.serie,undefined);
  assert.equal((await request('/api/activos','POST',{...linuxReview.borrador,estado:'Activo',
    token_importacion:linuxReview.alta},technician)).status,201);
  assert.equal((await request('/api/activos','POST',{...linuxReview.borrador,estado:'Activo',
    token_importacion:linuxReview.alta},technician)).status,409);
  await request('/api/activos','POST',{...oldFixture,nombre:'Coincidencia código',serie:'SERIE-COD-2',
    codigo_inventario:'PC-0200'},adminA);
  const ambiguous=await preview(JSON.stringify({...JSON.parse(win),codigo_inventario:'PC-0200'})).then(r=>r.json());
  assert.equal(ambiguous.coincidencias.length,2);
  assert.equal(ambiguous.activo,null);
  assert.equal(ambiguous.alta,false);
  const filtered=await request('/api/exportaciones/filtrados?location=Aula%20de%20importaci%C3%B3n','GET',null,reader);
  assert.equal(filtered.status,200);
  assert.match(filtered.headers.get('content-disposition'),/filtrados-\d{4}-\d{2}-\d{2}\.csv/);
  const filteredRows=parseReport(await filtered.text());
  assert.ok(filteredRows.some(r=>r.Equipo==='PC de inventario' && r['RAM (GB)']==='16'));
  assert.ok(filteredRows.every(r=>r['Aula o sala']==='Aula de importación'));
  const protectedCSV=await request('/api/exportaciones/filtrados?location=Aula%20de%20importaci%C3%B3n','GET',null,adminB).then(r=>r.text());
  assert.match(protectedCSV,/Código de inventario/);
  assert.deepEqual(parseReport(protectedCSV),[]);
  const sharedReport=parseReport(await request('/api/exportaciones/costes-licencias','GET',null,reader).then(r=>r.text()));
  assert.deepEqual(sharedReport.filter(r=>r.Producto==='Herramienta compartida')
    .map(r=>r['Equivalente mensual real (EUR)']).sort(),['5,00','5,01']);
  assert.ok(parseReport(await request('/api/exportaciones/intervenciones','GET',null,reader).then(r=>r.text()))
    .some(r=>r['Coste real (EUR)']==='25,35' && r['Estado registrado']==='Resuelta'));
  await ops('/certificados','POST',{nombre:'Certificado caducado',dominio:'caducado.example',vencimiento:'2026-01-01'});
  const exportAlerts=parseReport(await request('/api/exportaciones/caducidades','GET',null,reader).then(r=>r.text()));
  assert.ok(exportAlerts.some(r=>r.Elemento==='Certificado caducado' && /^-\d+$/.test(r['Días restantes'])));
  const audit=await (await request('/api/auditoria','GET',null,adminA)).json();
  assert.ok(audit.some(e=>e.autor_id===adminId && e.accion==='alta'));
  await t.test('lotes firmados, concurrencia, conservación y auditoría',async()=>{
    const csv='Equipo;Tipo de equipo;Sistema operativo;Estado operativo;RAM (GB)\r\nLote Ñ;PC;Ubuntu;Activo;16\r\nIncorrecto;PC;Linux;Activo;-3\r\nVM;PC;Otro;Activo;8';
    const batch=(action,body,cookie,token)=>fetch(origin+'/api/lotes/'+action,{method:'POST',body,
      headers:{Origin:origin,cookie,'Content-Type':'text/csv',...(token?{'X-Revision':token,'X-Confirmar':'si'}:{})}});
    assert.equal((await batch('revisar',csv,reader)).status,403);
    assert.equal((await batch('revisar',csv+'x'.repeat(500001),adminA)).status,413);
    assert.equal((await batch('revisar','encabezados;incorrectos\n1;2',adminA)).status,400);
    const review=await batch('revisar',csv,technician).then(r=>r.json());
    assert.deepEqual(review.filas.map(a=>a.estado),['Válida','Inválida','Duplicada']);
    assert.equal(parseReport(await batch('errores',csv,technician).then(r=>r.text())).length,2);
    assert.equal((await batch('confirmar',csv,reader,review.token)).status,403);
    for(const user of [adminA,adminB]) assert.equal((await batch('confirmar',csv,user,review.token)).status,409);
    assert.equal((await batch('confirmar',csv.replace('Ubuntu','Otro'),technician,review.token)).status,409);
    const attempts=await Promise.all([1,2].map(()=>batch('confirmar',csv,technician,review.token)));
    assert.deepEqual(attempts.map(r=>r.status).sort(),[201,409]);
    const created=await byName('Lote Ñ');
    assert.equal(created.ram_gb,16);
    assert.equal((await byName('VM')).tipo,'Máquina virtual');
    assert.equal((await batch('revisar',csv,adminB).then(r=>r.json())).validas,2);
    const events=await request('/api/auditoria','GET',null,adminA).then(r=>r.json());
    assert.ok(events.some(e=>e.accion==='importacion_csv' && e.email==='tecnico@example.test' && JSON.parse(e.detalle)['Válida']===1));
    const exported=await request('/api/activos/exportar','GET',null,reader).then(r=>r.text());
    assert.equal((await batch('revisar',exported,adminA).then(r=>r.json())).validas,0);
    const next=csv.replace('Lote Ñ','Segundo').replace('VM;','Tercero;');
    const before=await batch('revisar',next,adminA).then(r=>r.json());
    await request('/api/activos','POST',{...asset,nombre:'Tercero',direccion_ip:''},technician);
    assert.equal((await batch('confirmar',next,adminA,before.token)).status,409);
    assert.equal((await request('/api/activos','GET',null,reader).then(r=>r.json())).some(a=>a.nombre==='Segundo'),false);
  });
  await t.test('aislamiento de etiquetas, presupuesto e informes filtrados',async()=>{
    const id=(await byName('Lote Ñ')).id;
    for(const path of ['/q/'+id,'/etiquetas?ids='+id]){
      assert.equal((await request(path,'GET',null,adminB)).status,404);
      assert.equal((await request(path)).status,302);
    }
    assert.equal((await request('/q/'+id,'GET',null,reader)).headers.get('location'),'/inventario#equipos?id='+id);
    assert.equal((await request('/etiquetas?ids='+id,'GET',null,reader)).status,200);
    const body={aula:firstRoom.id,requisitos:criteria,precios:{ram:'55'}};
    assert.equal((await request('/api/presupuesto','POST',body,adminB)).status,404);
    assert.equal((await request('/api/presupuesto/csv','POST',body,reader)).status,200);
    for(const format of ['md','json']){
      const path='/api/exportaciones/resumen.'+format+'?identity=Lote';
      assert.equal((await request(path)).status,401);
      const text=await request(path,'GET',null,reader).then(r=>r.text());
      assert.match(text,/Lote Ñ/);
      assert.doesNotMatch(text,/usuario_id|hash|token|Host|Tercero/);
      assert.doesNotMatch(await request(path,'GET',null,adminB).then(r=>r.text()),/Lote Ñ/);
      const alerts='/api/exportaciones/caducidades.'+format+'?tipo=Certificado&estado=Caducado';
      const report=await request(alerts,'GET',null,reader).then(r=>r.text());
      assert.match(report,/Certificado caducado/);
      assert.doesNotMatch(report,/Garantía|Licencia/);
    }
    const plan='/api/renovacion/csv?edad=5&ciclo=6&dias=90&averias=2';
    assert.match(await request(plan,'GET',null,reader).then(r=>r.text()),/Lote Ñ/);
    assert.doesNotMatch(await request(plan,'GET',null,adminB).then(r=>r.text()),/Lote Ñ/);
  });
  await t.test('permisos vigentes en sesiones abiertas y aislamiento de rutas',async()=>{
    const readerId=members.find(m=>m.rol==='Lector').id;
    const assetId=row.id;
    const csv='Equipo;Tipo de equipo;Sistema operativo;Estado operativo\nNuevo;PC;Linux;Activo';
    const bulk=()=>fetch(origin+'/api/lotes/revisar',{method:'POST',body:csv,
      headers:{Origin:origin,cookie:reader,'Content-Type':'text/csv'}});
    assert.equal((await bulk()).status,403);
    assert.equal((await request('/api/importaciones/equipo/previsualizar','POST',{},reader)).status,403);
    assert.equal((await request('/api/usuarios/'+readerId,'PATCH',{rol:'Tecnico'},adminA)).status,204);
    assert.equal((await request('/api/me','GET',null,reader).then(r=>r.json())).rol,'Tecnico');
    assert.equal((await bulk()).status,200);
    assert.equal((await request('/api/usuarios/'+readerId,'PATCH',{rol:'Lector'},adminA)).status,204);
    assert.equal((await bulk()).status,403);
    assert.equal((await request('/api/activos/'+assetId+'/restaurar','POST',null,reader)).status,403);
    assert.equal((await request('/api/activos/'+assetId+'/restaurar','POST',null,technician)).status,403);
    assert.equal((await request('/api/activos/'+assetId+'/historial','GET',null,adminB).then(r=>r.json())).length,0);
    assert.equal((await request('/api/activos/'+assetId+'/historial','GET',null,reader)).status,200);
    assert.equal((await request('/api/auditoria','GET',null,reader)).status,403);
    for(const path of ['/api/activos/exportar','/api/exportaciones/resumen.json','/etiquetas?ids='+assetId,'/q/'+assetId]){
      const foreign=await request(path,'GET',null,adminB);
      if(path.includes('exportar') || path.includes('resumen')) assert.doesNotMatch(await foreign.text(),/PC 2/);
      else assert.equal(foreign.status,404);
      assert.equal((await request(path,'GET',null,reader)).status,path.startsWith('/q/')?302:200);
    }
    assert.equal((await request('/api/activos/'+assetId,'DELETE',null,adminA)).status,204);
    assert.equal((await request('/api/activos/'+assetId+'/restaurar','POST',null,reader)).status,403);
    assert.equal((await request('/api/activos/'+assetId+'/restaurar','POST',null,adminB)).status,404);
    assert.equal((await request('/api/activos/'+assetId+'/restaurar','POST',null,adminA)).status,204);
  });
  await t.test('ediciones y plazas concurrentes y reversión del lote',async()=>{
    const current=await byName('Lote Ñ');
    const edit=notes=>request('/api/activos/'+current.id,'PUT',{...asset,nombre:current.nombre,
      direccion_ip:'',version:current.version,notas:notes},technician);
    const edits=await Promise.all([edit('Primera'),edit('Segunda')]);
    assert.deepEqual(edits.map(r=>r.status).sort(),[200,409]);
    const oneSeat=await ops('/licencias','POST',{...license,nombre:'Una plaza',plazas:1}).then(r=>r.json());
    const reserve=id=>ops('/licencias/'+oneSeat.id+'/asignaciones','POST',{activo_id:id});
    const reservations=await Promise.all([reserve(current.id),reserve(host.id)]);
    assert.deepEqual(reservations.map(r=>r.status).sort(),[201,409]);
    const before=await byName(current.nombre);
    const invalid=await move({equipos:[to(before,firstRoom,2),to(await byName('Tercero'),foreignRoom,1)]});
    assert.equal(invalid.status,409);
    assert.deepEqual(await byName(current.nombre),before);
  });
  await t.test('recorrido completo de alta, ubicación, verificación e informe',async()=>{
    const created=await request('/api/activos','POST',{...asset,nombre:'Golden Path',direccion_ip:''},technician);
    assert.equal(created.status,201);
    const equipment=await created.json();
    const location=await makeRoom({espacio:'Aula Golden',filas:1,columnas:1,primer_puesto:1});
    assert.equal((await move({equipos:[to(equipment,location,1)]})).status,200);
    assert.equal((await request('/api/activos/'+equipment.id+'/verificar','POST',null,technician)).status,204);
    const report=await request('/api/exportaciones/filtrados?identity=Golden%20Path','GET',null,reader);
    assert.equal(parseReport(await report.text())[0].Equipo,'Golden Path');
    const history=await request('/api/activos/'+equipment.id+'/historial','GET',null,reader).then(r=>r.json());
    assert.ok(history.some(h=>h.accion==='traslado'));
    assert.ok(history.some(h=>h.accion==='verificacion'));
    assert.deepEqual(await request('/api/activos/'+equipment.id+'/historial','GET',null,adminB).then(r=>r.json()),[]);
  });
  await t.test('identificadores de inventario y series por organización',async()=>{
    const fixture={...asset,nombre:'Identidad A',direccion_ip:'',codigo_inventario:'AUD-84',serie:'System Serial Number'};
    const create=(body,account=adminA)=>request('/api/activos','POST',body,account);
    assert.equal((await create(fixture)).status,201);
    assert.equal((await create({...fixture,nombre:'Identidad B',codigo_inventario:'aud-84'})).status,409);
    assert.equal((await create({...fixture,nombre:'Identidad B',codigo_inventario:'AUD-85'})).status,201);
    assert.equal((await create(fixture,adminB)).status,201);
    assert.equal((await create({...fixture,nombre:'Identidad fiable',codigo_inventario:'AUD-86',serie:'AUD-SN-123'})).status,201);
    assert.equal((await create({...fixture,nombre:'Identidad duplicada',codigo_inventario:'AUD-87',serie:'aud sn 123'})).status,409);
  });
});
