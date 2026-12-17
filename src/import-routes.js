const express = require('express');
const { createHmac, timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');
const { withOrganization } = require('./organization');
const { validateAsset } = require('./asset-validation');
const { hardwareFields, validatePreparationHardware } = require('./preparation-hardware');
const { fail, id } = require('./operations-values');
const { serialKey, checkDuplicates } = require('./asset-identity');

const maximumBytes = 100000;
const technical = ['nombre','tipo','marca','modelo','serie','procesador','ram_gb','gpu','almacenamiento',
  'sistema_operativo','direccion_ip','software',...hardwareFields];
const numeric = new Set(['ram_gb','almacenamiento_total_gb','almacenamiento_libre_gb']);

function readImport(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) fail(400,'Selecciona un archivo JSON.');
  if (buffer.length > maximumBytes) fail(413,'El archivo supera el límite de 100 KB.');
  let source;
  try {
    source = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer));
  } catch { fail(400,'JSON no válido. Revisa que el archivo tenga sintaxis JSON y codificación UTF-8.'); }
  if (!source || typeof source !== 'object' || Array.isArray(source)) fail(400,'El JSON debe contener una sola ficha.');
  const unknown = Object.keys(source).filter(key=>!technical.includes(key) && key!=='codigo_inventario');
  if (unknown.length) fail(400,'JSON no válido: campo no permitido «' + unknown[0].slice(0,100) + '».');
  const values = {};
  for (const [key,value] of Object.entries(source)) {
    if (value === null || (typeof value==='string' && !value.trim())) {
      values[key]=null;
      continue;
    }
    const limit = key==='software' ? 8000 : 120;
    if (numeric.has(key)) {
      if (!Number.isInteger(value) || value < (key==='ram_gb' ? 1 : 0) ||
          value > (key==='ram_gb' ? 9999999 : 999999999)) fail(400,'Número inválido en «'+key+'».');
      values[key]=value;
    } else {
      if (typeof value!=='string' || value.length>limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value))
        fail(400,'Texto inválido en «'+key+'».');
      values[key]=value.trim();
    }
  }
  if (!values.nombre || !values.sistema_operativo) fail(400,'JSON incompleto: faltan el nombre o el sistema operativo.');
  const technicalData=Object.fromEntries(Object.entries(values).filter(([key,value])=>technical.includes(key) && value!==null));
  const checked=validateAsset({ ...technicalData,tipo:technicalData.tipo || 'PC',estado:'Activo' });
  if (!checked) fail(400,'Revisa el tipo de equipo, la IP y el formato de software «programa | versión».');
  if (!validatePreparationHardware(technicalData,checked)) fail(400,'Revisa los datos de almacenamiento y virtualización.');
  for (const key of Object.keys(technicalData)) if (!numeric.has(key)) values[key]=checked[key];
  if (!serialKey(values.serie)) values.serie=null;
  return values;
}

function codeKey(value) { return value?.trim().toLowerCase() || null; }
function matchAssets(rows, values) {
  const serial=serialKey(values.serie), code=codeKey(values.codigo_inventario);
  return rows.filter(row=>(serial && serialKey(row.serie)===serial) || (code && codeKey(row.codigo_inventario)===code));
}

function normalizedIp(value) {
  return isIP(value)===6 ? new URL('http://['+value+']').hostname : value;
}

function differences(current, values) {
  return technical.map(key=>{
    const incoming=values[key] ?? null;
    const before=current[key] ?? null;
    const equal=key==='direccion_ip'
      ? normalizedIp(incoming)===normalizedIp(before) : incoming===before;
    return { campo:key, anterior:before, nuevo:incoming,
      estado:incoming===null ? 'Desconocido' : equal ? 'Sin cambios' : before===null ? 'Nuevo' : 'Modificado' };
  });
}
function tokenCodec(secret) {
  const sign=value=>createHmac('sha256',secret).update('inventario-importacion:'+value).digest('base64url');
  function encode(draft) {
    const data=Buffer.from(JSON.stringify(draft)).toString('base64url');
    return data+'.'+sign(data);
  }
  function decode(token) {
    if (typeof token!=='string' || token.length>30000 || !/^[\w-]+\.[\w-]{43}$/.test(token))
      fail(400,'Previsualización inválida.');
    const [data,signature]=token.split('.');
    if (!timingSafeEqual(Buffer.from(signature),Buffer.from(sign(data)))) fail(400,'Previsualización inválida.');
    return JSON.parse(Buffer.from(data,'base64url').toString('utf8'));
  }
  return { encode,decode };
}
const assetProjection = technical.map(key=>key==='direccion_ip' ? 'host(direccion_ip) AS direccion_ip' : key)
  .concat(['id','version','archivado','codigo_inventario']).join(',');

function validatePreview(codec, value, org, user) {
  const token=codec.decode(value);
  if (token.org!==org || token.user!==user) fail(403,'Previsualización no disponible.');
  if (Date.now()>token.expiry) fail(409,'La previsualización ha caducado. Vuelve a revisar el archivo.');
  return token;
}

async function confirmImportCreation(db, org, user, value, secret) {
  const token=validatePreview(tokenCodec(secret),value,org,user);
  if (token.asset!==null) fail(400,'La previsualización corresponde a un equipo existente.');
  const {rows}=await db.query('SELECT serie,codigo_inventario FROM activos WHERE organizacion_id=$1',[org]);
  if (matchAssets(rows,token.values).length) fail(409,'Ya existe una coincidencia. Vuelve a previsualizar el archivo.');
  await db.query("SELECT set_config('app.origen_importacion','json',true)");
}

function installImportRoutes(app,pool,permission,secret) {
  const codec=tokenCodec(secret);
  app.post('/api/importaciones/equipo/previsualizar',...permission('editar'),
    express.raw({type:'application/octet-stream',limit:maximumBytes}),async(req,res)=>{
      const values=readImport(req.body);
      const org=req.member.organizacion_id;
      const {rows}=await pool.query(`SELECT ${assetProjection} FROM activos WHERE organizacion_id=$1 ORDER BY id`,[org]);
      const matches=matchAssets(rows,values);
      const selected=req.query.activo ? rows.find(row=>row.id===id(req.query.activo)) : matches.length===1 ? matches[0] : null;
      if (req.query.activo && !selected) fail(404,'Equipo no disponible.');
      const current=selected && !selected.archivado ? selected : null;
      const comparison=current ? differences(current,values) : [];
      const draft=Object.fromEntries(technical.filter(key=>values[key]!=null).map(key=>[key,values[key]]));
      const expiry=Date.now()+15*60*1000;
      const token=current && codec.encode({org,user:req.session.userId,asset:current.id,version:current.version,values:draft,expiry});
      const alta=!selected && !matches.length && codec.encode({org,user:req.session.userId,asset:null,
        values:{serie:values.serie,codigo_inventario:values.codigo_inventario},expiry});
      res.json({ borrador:draft, coincidencias:matches.map(({id,nombre,archivado})=>({id,nombre,archivado})),
        activo:current ? {id:current.id,nombre:current.nombre} : null, diferencias:comparison, token, alta });
    });

  app.post('/api/importaciones/equipo/confirmar',...permission('editar'),async(req,res)=>{
    const token=validatePreview(codec,req.body?.token,req.member.organizacion_id,req.session.userId);
    if (!token.asset) fail(400,'La previsualización corresponde a un alta.');
    const keys=req.body?.campos;
    if (!Array.isArray(keys) || keys.some(key=>!technical.includes(key)) || new Set(keys).size!==keys.length)
      fail(400,'Selección de campos inválida.');
    const updated=await withOrganization(pool,req.session.userId,'editar',async(db,org)=>{
      const {rows:[current]}=await db.query(`SELECT ${assetProjection} FROM activos WHERE id=$1 AND organizacion_id=$2 AND NOT archivado FOR UPDATE`,
        [token.asset,org]);
      if (!current) fail(404,'Equipo no disponible.');
      if (current.version!==token.version) fail(409,'El equipo cambió. Vuelve a previsualizar y revisar las diferencias.');
      const allowed=new Set(differences(current,token.values).filter(item=>['Nuevo','Modificado'].includes(item.estado)).map(item=>item.campo));
      if (keys.some(key=>!allowed.has(key))) fail(400,'Selecciona únicamente campos nuevos o modificados.');
      if (!keys.length) return { id:current.id, cambios:0 };
      const patch=Object.fromEntries(keys.map(key=>[key,token.values[key]]));
      const merged={...current,...patch};
      if (merged.almacenamiento_libre_gb!=null && merged.almacenamiento_total_gb!=null &&
          merged.almacenamiento_libre_gb>merged.almacenamiento_total_gb) fail(400,'El espacio libre supera la capacidad total resultante.');
      if (keys.some(key=>['nombre','serie','direccion_ip'].includes(key))) await checkDuplicates(db,org,merged,current.id);
      await db.query("SELECT set_config('app.origen_importacion','json',true)");
      await db.query(`UPDATE activos SET ${keys.map((key,i)=>key+'=$'+(i+3)).join(',')}
        WHERE id=$1 AND organizacion_id=$2`,[current.id,org,...keys.map(key=>patch[key])]);
      return {id:current.id,cambios:keys.length};
    });
    res.json(updated);
  });
}
module.exports = { installImportRoutes, readImport, matchAssets, differences, confirmImportCreation };
