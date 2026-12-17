const locationFields = ["pais", "region", "localidad", "edificio", "planta", "espacio"];
function roomName(a) {
  return locationFields.map(field => a[field]).filter(Boolean).join(" / ") || "Sin ubicación";
}

function hardware(a) {
  return [a.marca, a.modelo, a.procesador, a.ram_gb && a.ram_gb + ' GB RAM',
    a.gpu, a.almacenamiento].filter(Boolean).join(' · ');
}

function matches(value, query) {
  return !query || (value || '').toLowerCase().includes(query.trim().toLowerCase());
}

function filterAssets(assets, status, query = {}) {
  return assets.filter(a =>
    (status === 'Todos' || a.estado === status)
    && matches([a.nombre, a.direccion_ip].join(" "), query.identity)
    && matches(roomName(a), query.location)
    && matches([hardware(a), a.serie].join(' '), query.hardware)
    && (!query.ram || (a.ram_gb != null && a.ram_gb >= Number(query.ram)))
    && matches(a.almacenamiento, query.storage)
    && matches(a.serie, query.serial)
    && matches(a.codigo_inventario, query.code)
    && matches(a.sistema_operativo, query.os)
    && matches(a.software, query.software));
}

function groupRooms(assets) {
  const rooms = new Map();
  for (const a of assets) {
    const name = roomName(a);
    if (!rooms.has(name)) rooms.set(name, { count: 0, profiles: new Map() });
    const room = rooms.get(name);
    room.count++;
    const profile = [a.marca, a.modelo, a.procesador, a.ram_gb && a.ram_gb + ' GB',
      a.gpu, a.almacenamiento, a.sistema_operativo, a.software]
      .map(value => value || '—').join(' · ');
    room.profiles.set(profile, (room.profiles.get(profile) || 0) + 1);
  }
  return rooms;
}

if (typeof module !== 'undefined') {
  module.exports = filterAssets;
  module.exports.groupRooms = groupRooms;
  module.exports.roomName = roomName;
}
