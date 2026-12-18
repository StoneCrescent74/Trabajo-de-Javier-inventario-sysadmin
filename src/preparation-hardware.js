const numericFields = ['almacenamiento_total_gb', 'almacenamiento_libre_gb'];
const storageTypes = ['HDD','SSD SATA','SSD NVMe','Otro'];
const virtualizationStates = ['compatible','habilitada','deshabilitada','desconocida'];
const hardwareFields = [...numericFields, 'almacenamiento_tipo', 'virtualizacion'];

function validatePreparationHardware(body, asset) {
  for (const key of hardwareFields) {
    if (!Object.hasOwn(body,key)) continue;
    const value = body[key];
    if (value === '' || value === null) {
      asset[key] = null;
    } else if (numericFields.includes(key)) {
      if (!['number','string'].includes(typeof value) || !/^\d{1,9}$/.test(String(value))) return null;
      asset[key] = Number(value);
    } else {
      const allowed = key === 'almacenamiento_tipo' ? storageTypes : virtualizationStates;
      if (!allowed.includes(value)) return null;
      asset[key] = value;
    }
  }
  if (asset.almacenamiento_libre_gb != null && asset.almacenamiento_total_gb != null &&
      asset.almacenamiento_libre_gb > asset.almacenamiento_total_gb) return null;
  return asset;
}
module.exports = { hardwareFields, storageTypes, validatePreparationHardware };
