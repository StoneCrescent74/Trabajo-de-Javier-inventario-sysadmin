// Adaptación de GeoNames (CC BY 4.0) mediante cities.json. Solo usamos nombres y divisiones.
const names = new Intl.DisplayNames(['es'], { type: 'region' });
const regions = new Map(require('cities.json/admin1.json').map(a => [a.code, a.name]));
const comunidades = {
  '07': 'Islas Baleares', 51: 'Andalucía', 53: 'Canarias', 54: 'Castilla-La Mancha',
  60: 'Comunidad Valenciana', 32: 'Navarra', 52: 'Aragón', 55: 'Castilla y León',
  56: 'Cataluña', 59: 'País Vasco', 29: 'Comunidad de Madrid', 31: 'Región de Murcia',
};
for (const [code, name] of Object.entries(comunidades)) regions.set('ES.' + code, name);

const catalog = new Map();
for (const { country, admin1, name } of require('cities.json')) {
  if (!catalog.has(country)) catalog.set(country, []);
  const region = regions.get(country + '.' + admin1) || '';
  catalog.get(country).push([name, region]);
}
const countries = Array.from(catalog.keys(), code => ({ code, name: names.of(code) }));
countries.sort((a, b) => a.name.localeCompare(b.name, 'es'));

module.exports = { countries, catalog };
