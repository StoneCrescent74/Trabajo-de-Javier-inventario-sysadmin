function serialKey(value) {
  if (typeof value !== 'string') return null;
  const key = value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const generic = new Set(['tobefilledbyoem','filledbyoem','defaultstring','systemserialnumber','serialnumber',
    'notavailable','notapplicable','notspecified','unknown','none','null','na','oem','noserialnumber',
    'sinserie','sinnumerodeserie','desconocido','123456','12345678','0123456789']);
  return !key || generic.has(key) || /^([0fx])\1*$/.test(key) ? null : key;
}

async function checkDuplicates(client, org, asset, id = 0) {
  const identity = await client.query(`SELECT 1 FROM activos WHERE organizacion_id=$1 AND id<>$2
    AND NOT archivado AND (lower(trim(nombre))=lower(trim($3))
      OR ($4::inet IS NOT NULL AND direccion_ip=$4::inet)) LIMIT 1`,
    [org,id,asset.nombre,asset.direccion_ip || null]);
  const key = serialKey(asset.serie);
  const serials = key ? await client.query(`SELECT serie FROM activos WHERE organizacion_id=$1 AND id<>$2
    AND NOT archivado AND serie IS NOT NULL`,[org,id]) : {rows:[]};
  if (identity.rowCount || serials.rows.some(row=>serialKey(row.serie)===key))
    throw Object.assign(new Error('Ya existe un equipo activo con ese nombre, serie o IP.'),{status:409});
}
module.exports = { serialKey, checkDuplicates };
