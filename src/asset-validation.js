const { isIP } = require('node:net');

const assetTypes = ['Servidor', 'Máquina virtual'];
const assetStatuses = ['Activo', 'En mantenimiento', 'Baja'];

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
    || !isIP(asset.direccion_ip)
    || !asset.sistema_operativo
    || asset.sistema_operativo.length > 120
    || !assetStatuses.includes(asset.estado)
  ) {
    return null;
  }

  return asset;
}

module.exports = { assetStatuses, validateAsset };