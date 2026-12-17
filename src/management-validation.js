const textFields = ['responsable','etiquetas','proveedor','notas','codigo_inventario'];
function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10) === value;
}
function validateManagement(body, asset) {
  for (const key of [...textFields,'entorno','fecha_compra','fin_garantia']) {
    if (body[key] === undefined) continue;
    if (body[key] !== null && typeof body[key] !== 'string') return null;
    const value = (body[key] || '').trim();
    if (value.length > (key === 'notas' ? 4000 : 120)) return null;
    if (value && key === 'entorno' && !['Producción','Pruebas','Desarrollo'].includes(value)) return null;
    if (value && ['fecha_compra','fin_garantia'].includes(key) && !validDate(value)) return null;
    asset[key] = value;
  }
  if (asset.fecha_compra && asset.fin_garantia && asset.fin_garantia < asset.fecha_compra) return null;
  return asset;
}
module.exports = { validDate, validateManagement };
