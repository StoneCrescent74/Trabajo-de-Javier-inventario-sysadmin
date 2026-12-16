const { isIP } = require('node:net');

const assetTypes = ['Servidor', 'Máquina virtual', 'PC', 'Portátil'];
const assetStatuses = ['Activo', 'En mantenimiento', 'Baja'];

const extraFields = [
  'marca', 'modelo', 'serie', 'procesador', 'ram_gb', 'gpu',
  'almacenamiento', 'software', 'edificio', 'planta', 'espacio',
  'pais', 'region', 'localidad',
];

function validateDetails(body, asset) {
  for (const key of extraFields) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== 'string' &&
        !(key === 'ram_gb' && Number.isInteger(body[key]))) return false;
    const value = String(body[key]).trim();
    if (value.length > (key === 'software' ? 8000 : 120)) return false;
    asset[key] = value;
  }
  if (asset.ram_gb && !/^[1-9]\d{0,6}$/.test(asset.ram_gb)) return false;
  if (asset.software) {
    const lines = asset.software.split(/\r?\n/);
    if (!lines.every(line => {
      const parts = line.split('|');
      return parts.length === 2 && parts.every(part => part.trim());
    })) return false;
    asset.software = lines.map(line => line.split('|').map(v => v.trim()).join(' | ')).sort().join('\n');
  }
  return true;
}

function validateAsset(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;

  const asset = {
    nombre: typeof body.nombre === 'string' ? body.nombre.trim() : '',
    tipo: typeof body.tipo === 'string' ? body.tipo : '',
    direccion_ip: typeof body.direccion_ip === 'string' ? body.direccion_ip.trim() : '',
    sistema_operativo: typeof body.sistema_operativo === 'string'
      ? body.sistema_operativo.trim()
      : '',
    estado: typeof body.estado === 'string' ? body.estado : '',
  };

  if (
    !asset.nombre
    || asset.nombre.length > 120
    || !assetTypes.includes(asset.tipo)
    || (body.direccion_ip != null && typeof body.direccion_ip !== "string")
    || (asset.direccion_ip && !isIP(asset.direccion_ip))
    || !asset.sistema_operativo
    || asset.sistema_operativo.length > 120
    || !assetStatuses.includes(asset.estado)
  ) {
    return null;
  }

  return validateDetails(body, asset) ? asset : null;
}

module.exports = { assetStatuses, validateAsset, extraFields };