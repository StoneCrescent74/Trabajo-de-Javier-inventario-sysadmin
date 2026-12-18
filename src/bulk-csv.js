const express=require('express');
const Papa=require('papaparse');
const {createHmac,createHash,timingSafeEqual}=require('node:crypto');
const {isIP}=require('node:net');
const {inventoryColumns}=require('./export-routes');
const {serialKey}=require('./asset-identity');
const {withOrganization}=require('./organization');
const {fail}=require('./operations-values');
const {sendCSV}=require('./csv');

const normalize=s=>s.trim().normalize('NFKC').toLowerCase();
const headers=new Map();
for(const [key,label] of [...inventoryColumns,['notas','Notas'],['nombre','Nombre'],['tipo','Tipo'],['estado','Estado']]){
  headers.set(normalize(label),key);
  headers.set(key,key);
}
function parseFile(buffer) {
  if(!Buffer.isBuffer(buffer)||!buffer.length) fail(400,'Selecciona un CSV con datos.');
  let text;
  try { text=new TextDecoder('utf-8',{fatal:true}).decode(buffer); }
  catch { fail(400,'Guarda el archivo como UTF-8.'); }
  if(text.includes('\0')) fail(400,'El archivo contiene caracteres binarios.');
  const first=text.split(/[\r\n]/,1)[0];
  const delimiter=[';',',','\t'].find(d=>first.includes(d));
  if(!delimiter) fail(400,'Usa punto y coma, coma o tabulador.');
  const {data,errors}=Papa.parse(text.replace(/\r\n?/g,'\n'),{delimiter,skipEmptyLines:false,preview:503});
  if(errors.length) fail(400,'Comillas incorrectas cerca de la fila '+(errors[0].row+1)+'.');
  const keys=data.shift().map(label=>headers.get(normalize(label)));
  if(keys.includes(undefined)||new Set(keys).size!==keys.length) fail(400,'Hay encabezados desconocidos o repetidos. Descarga la plantilla.');
  for(const key of ['nombre','tipo','sistema_operativo','estado']) if(!keys.includes(key)) fail(400,'Falta la columna '+key+'.');
  if(data.at(-1)?.length===1 && data.at(-1)[0]==='') data.pop();
  if(!data.length||data.length>500) fail(400,'El CSV debe tener entre 1 y 500 filas de datos.');
  return data.map((cells,index)=>({
    fila:index+2,estructura:cells.length===keys.length,
    raw:Object.fromEntries(keys.map((key,i)=>[key,cells[i]?.trim()||''])),
  }));
}
function identities(a) {
  const ip=a.direccion_ip;
  return {nombre:normalize(a.nombre),serie:serialKey(a.serie),código:normalize(a.codigo_inventario||''),
    IP:isIP(ip)===6?new URL('http://['+ip+']/').hostname:ip};
}
function explain(raw){
  if(!raw.nombre||!raw.sistema_operativo) return 'Falta el nombre o el sistema operativo.';
  if(!['PC','Portátil','Servidor','Máquina virtual'].includes(raw.tipo)) return 'Tipo de equipo no reconocido.';
  if(!['Activo','En mantenimiento','Baja'].includes(raw.estado)) return 'Estado operativo no reconocido.';
  if(raw.direccion_ip && (!isIP(raw.direccion_ip)||raw.direccion_ip.includes('%'))) return 'Dirección IP no válida.';
  if(raw.ram_gb && !/^[1-9]\d{0,6}$/.test(raw.ram_gb)) return 'La RAM debe ser un entero positivo.';
  if(raw.fecha_compra && raw.fin_garantia && raw.fecha_compra>raw.fin_garantia) return 'La garantía termina antes de la compra.';
  if(raw.entorno && !['Producción','Pruebas','Desarrollo'].includes(raw.entorno)) return 'Entorno no reconocido.';
  if(raw.software && raw.software.split('\n').some(line=>line.split('|').length!==2 || line.split('|').some(v=>!v.trim())))
    return 'Software incorrecto. Escribe programa | versión por línea.';
  for(const field of ['fecha_compra','fin_garantia']) if(raw[field] && !require('./management-validation').validDate(raw[field]))
    return 'Fecha incorrecta en '+field+'. Usa AAAA-MM-DD.';
  for(const field of ['almacenamiento_total_gb','almacenamiento_libre_gb']) if(raw[field] && !/^\d{1,9}$/.test(raw[field]))
    return 'Capacidad incorrecta en '+field+'. Usa un entero en GB.';
  if(raw.almacenamiento_total_gb && Number(raw.almacenamiento_libre_gb)>Number(raw.almacenamiento_total_gb))
    return 'El espacio libre supera la capacidad total.';
  return 'Revisa tipo de almacenamiento, virtualización y longitud de los campos.';
}

function review(records,existing,validate) {
  const index=new Map();
  function add(asset,ref){
    const keys=[];
    for(const [field,value] of Object.entries(identities(asset))){
      if(!value) continue;
      const key=field+':'+value;
      if(!index.has(key)) index.set(key,[]);
      index.get(key).push(ref);
      keys.push(key);
    }
    return keys;
  }
  for(const a of existing) add(a,'equipo '+a.id);
  const rows=records.map(({fila,estructura,raw})=>{
    const asset=estructura && !raw.direccion_ip?.includes('%') && validate(raw);
    const ref='fila '+fila;
    return {fila,nombre:raw.nombre.slice(0,120),asset,ref,keys:asset?add(asset,ref):[],
      error:asset?'':estructura?explain(raw):'Número incorrecto de columnas.'};
  });
  const valid=[];
  const report=rows.map(({fila,nombre,asset,ref,keys,error})=>{
    const collisions=keys.filter(k=>index.get(k).length>1);
    const matches=new Set(collisions.flatMap(k=>index.get(k)).filter(v=>v!==ref));
    const estado=error?'Inválida':matches.size>1?'Ambigua':matches.size?'Duplicada':'Válida';
    if(estado==='Válida') valid.push(asset);
    const reason=error || (matches.size?'Coincide por '+collisions.map(k=>k.split(':')[0]).join(', ')+' con '+[...matches].slice(0,3).join(', '):'');
    return {fila,nombre,estado,motivo:reason,accion:reason?'Omitir':'Crear'};
  });
  return {valid,report};
}

function installBulk(app,pool,permission,{validated,insertAsset,organizationEvent,secret}) {
  const base='/api/lotes/';
  const raw=express.raw({type:'text/csv',limit:500000,inflate:false});
  app.get(base+'plantilla',...permission('editar'),(req,res)=>sendCSV(res,'plantilla',[
    ['Equipo','Tipo de equipo','Sistema operativo','Estado operativo','Código de inventario','Número de serie','Dirección IP','RAM (GB)','Aula o sala'],
    ['PC-Ejemplo-01','PC','Ubuntu','Activo','DEMO-01','PRUEBA-1','192.0.2.10',16,'Aula Ñ'],
    ['Portátil de ejemplo','Portátil','Windows 11','Activo','DEMO-02','PRUEBA-2','192.0.2.11',8,'Aula 2']]));
  async function inspect(db,org,req,expires){
    const records=parseFile(req.body);
    const {rows}=await db.query('SELECT id,nombre,serie,codigo_inventario,host(direccion_ip) AS direccion_ip FROM activos WHERE organizacion_id=$1',[org]);
    const {valid,report}=review(records,rows,validated);
    const signature=createHmac('sha256',secret).update(JSON.stringify(['csv',org,req.session.userId,expires,report])).update(req.body).digest('hex');
    return {valid,report,token:expires+'.'+signature};
  }
  for(const action of ['revisar','errores']) app.post(base+action,...permission('editar'),raw,async(req,res)=>{
    const {valid,report,token}=await inspect(pool,req.member.organizacion_id,req,Date.now()+900000);
    if(action==='errores') return sendCSV(res,'errores-importacion',[['Fila','Equipo','Estado','Motivo','Acción'],
      ...report.filter(r=>r.motivo).map(r=>[r.fila,r.nombre,r.estado,r.motivo,r.accion])]);
    res.json({filas:report,validas:valid.length,token});
  });
  app.post(base+'confirmar',...permission('editar'),raw,async(req,res)=>{
    const token=req.get('X-Revision')||'';
    const fingerprint=createHash('sha256').update(token).digest('hex');
    const expires=Number(token.split('.')[0]);
    if(req.get('X-Confirmar')!=='si'||!/^\d{13}\.\w{64}$/.test(token)||expires<Date.now()) fail(409,'Confirma una revisión vigente.');
    const result=await withOrganization(pool,req.session.userId,'editar',async(db,org)=>{
      const batch=await inspect(db,org,req,expires);
      if(!timingSafeEqual(Buffer.from(token),Buffer.from(batch.token))||!batch.valid.length ||
        (await db.query('SELECT 1 FROM eventos_organizacion WHERE organizacion_id=$1 AND revision_csv=$2',[org,fingerprint])).rowCount)
        fail(409,'El lote ha cambiado o ya se importó. Repite la revisión.');
      for(const a of batch.valid) await insertAsset(db,org,req.session.userId,a);
      const counts={};
      for(const row of batch.report) counts[row.estado]=(counts[row.estado]||0)+1;
      await organizationEvent(db,org,req.session.userId,'importacion_csv',JSON.stringify(counts),fingerprint);
      return {creados:batch.valid.length,omitidos:batch.report.length-batch.valid.length};
    });
    res.status(201).json(result);
  });
}
module.exports={installBulk,parseFile,review};
