const { revision, reportCSV } = require('../public/preparacion');
const { storageTypes } = require('./preparation-hardware');

function versionParts(value) {
  return typeof value === 'string' && /^\d{1,9}(\.\d{1,9}){0,7}$/.test(value)
    ? value.split('.').map(Number) : null;
}

function compareVersions(actual, minimum) {
  const a = versionParts(actual), b = versionParts(minimum);
  if (!a || !b) return null;
  for (let i=0; i<Math.max(a.length,b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

function validateRequirements(body) {
  if (!body || typeof body !== 'object') return null;
  const { puestos, dias, ram, total, libre, tipo, virtualizacion, programas } = body;
  const within = (value,min,max) => Number.isInteger(value) && value >= min && value <= max;
  if (!within(puestos,1,900) || !within(dias,1,3650) || ![ram,total,libre].every(n => within(n,0,999999999)) ||
      (tipo !== '' && !storageTypes.includes(tipo)) || !['','compatible','habilitada'].includes(virtualizacion) ||
      !Array.isArray(programas) || programas.length > 30) return null;
  const checked = [];
  for (const program of programas) {
    if (!program || typeof program.nombre !== 'string' || typeof program.minima !== 'string') return null;
    const nombre = program.nombre.trim();
    const minima = program.minima.trim();
    if (!nombre || nombre.length > 120 || (minima && !versionParts(minima)) ||
        checked.some(item => item.nombre.toLowerCase() === nombre.toLowerCase())) return null;
    checked.push({ nombre, minima });
  }
  return { puestos,dias,ram,total,libre,tipo,virtualizacion,programas:checked };
}

function evaluateSeat(asset, room, requirements, now) {
  const motivos = [], pendientes = [], intervenciones = new Set();
  const physical = asset.tipo !== 'Máquina virtual';
  const assigned = Number.isInteger(asset.puesto) && asset.puesto >= 1 && asset.puesto <= room.filas*room.columnas;
  const eligible = physical && assigned && asset.estado === 'Activo';
  const modification = (kind, message) => { motivos.push(message); intervenciones.add(kind); };
  if (!physical) motivos.push('Máquina virtual');
  if (physical && !assigned) motivos.push('Sin puesto físico asignado');
  if (asset.estado !== 'Activo') motivos.push('Estado operativo: ' + asset.estado);

  if (physical) {
    const verified = Date.parse(asset.verificado_en);
    if (!Number.isFinite(verified) || verified > now || revision(asset,requirements.dias,now) !== 'Vigente')
      pendientes.push('Verificación ausente, caducada o inválida');
    const minimum = (actual, required, label, category) => {
      if (!required) return;
      if (actual == null) pendientes.push(label + ' sin registrar');
      else if (actual < required) modification(category, label + ' insuficiente (' + actual + ' GB de ' + required + ' GB)');
    };
    minimum(asset.ram_gb,requirements.ram,'RAM','RAM');
    minimum(asset.almacenamiento_total_gb,requirements.total,'Capacidad total','Almacenamiento');
    minimum(asset.almacenamiento_libre_gb,requirements.libre,'Espacio libre','Liberar espacio');
    if (requirements.tipo) {
      if (!asset.almacenamiento_tipo) pendientes.push('Tipo de almacenamiento sin registrar');
      else if (requirements.tipo !== asset.almacenamiento_tipo) modification('Tipo de almacenamiento','Tipo de almacenamiento: ' + asset.almacenamiento_tipo);
    }
    if (requirements.virtualizacion) {
      if (!asset.virtualizacion || asset.virtualizacion === 'desconocida') pendientes.push('Virtualización desconocida');
      else if (requirements.virtualizacion === 'habilitada') {
        if (asset.virtualizacion === 'compatible') pendientes.push('Habilitación de virtualización sin verificar');
        if (asset.virtualizacion === 'deshabilitada') modification('Virtualización','Virtualización deshabilitada');
      }
    }
    const installed = (asset.software || '').split('\n').map(line => line.split('|').map(part => part.trim()));
    for (const { nombre,minima } of requirements.programas) {
      if (!asset.software) {
        pendientes.push('Software sin registrar: ' + nombre);
        continue;
      }
      const versions = installed.filter(([name]) => name.toLowerCase() === nombre.toLowerCase()).map(([,version]) => version);
      if (!versions.length) modification('Instalación','Programa no registrado: ' + nombre);
      else if (minima) {
        const comparisons = versions.map(version => compareVersions(version,minima));
        if (comparisons.some(result => result !== null && result >= 0)) continue;
        if (comparisons.includes(null)) pendientes.push('Versión no comparable: ' + nombre + ' (' + versions.join(', ') + ')');
        else modification('Actualización',nombre + ' requiere versión ' + minima + ' o posterior');
      }
    }
  }
  return { id:asset.id,nombre:asset.nombre,codigo:asset.codigo_inventario,estado:asset.estado,
    puesto:assigned ? room.primer_puesto + asset.puesto - 1 : null, elegible:eligible, motivos,pendientes,
    intervenciones:[...intervenciones], compatible:eligible && motivos.length === 0 && pendientes.length === 0 };
}

function compareClassrooms(rooms, requirements, now = Date.now()) {
  const results = rooms.map(room => {
    const capacidad = room.filas * room.columnas || null;
    const equipos = room.equipos.filter(asset => !asset.archivado).map(asset => evaluateSeat(asset,room,requirements,now));
    const disponibles = capacidad === null ? null : new Set(equipos.filter(item => item.compatible).map(item => item.puesto)).size;
    const candidates = equipos.filter(item => item.elegible);
    const category = name => candidates.filter(item => item.intervenciones.includes(name)).length;
    return {
      id:room.id,nombre:room.nombre,capacidad,disponibles,equipos,solicitados:requirements.puestos,
      faltan:disponibles === null ? null : Math.max(0,requirements.puestos - disponibles),
      porcentaje:disponibles === null ? null : Math.round(1000 * Math.min(disponibles,requirements.puestos) / requirements.puestos) / 10,
      pendientes:equipos.filter(item => item.pendientes.length > 0).length,
      modificaciones:candidates.filter(item => item.intervenciones.length > 0).length,
      ram:category('RAM'),almacenamiento:category('Almacenamiento'),software:category('Instalación'),
      actualizar:category('Actualización'), liberar:category('Liberar espacio'), cambiarTipo:category('Tipo de almacenamiento'),
    };
  });
  return results.sort((a,b) =>
    Number(a.capacidad === null) - Number(b.capacidad === null) ||
    (a.faltan ?? Infinity) - (b.faltan ?? Infinity) ||
    a.modificaciones - b.modificaciones || a.pendientes - b.pendientes ||
    (b.disponibles ?? 0) - (a.disponibles ?? 0) || a.id-b.id);
}

function comparisonCSV(requirements, results, date) {
  const criteria = [date,requirements.puestos,requirements.ram,requirements.total,requirements.libre,requirements.tipo,
    requirements.virtualizacion,requirements.dias,requirements.programas.map(p => p.nombre + (p.minima ? ' >= ' + p.minima : '')).join(' | ')];
  const rows = [['Evaluado UTC','Puestos solicitados','RAM mínima GB','Capacidad total mínima GB','Espacio libre mínimo GB',
    'Tipo de almacenamiento','Virtualización','Vigencia en días','Programas','Registro','ID aula','Aula','Capacidad física',
    'Puestos compatibles y disponibles','Puestos que faltan','Cumplimiento % (denominador: puestos solicitados; máximo 100%)',
    'Equipos pendientes','Equipos con modificaciones','Ampliación RAM','Ampliación almacenamiento','Instalación software','Actualización software','Liberar espacio','Cambiar tipo','ID equipo','Código inventario',
    'Equipo','Puesto','Estado operativo','Resultado','Motivos','Pendientes de verificar','Cambios a evaluar']];
  if (!results.length) rows.push([...criteria,'Sin ubicaciones']);
  for (const room of results) {
    const metrics = [room.id,room.nombre,room.capacidad ?? 'Desconocida',room.disponibles,room.faltan,room.porcentaje,
      room.pendientes,room.modificaciones,room.ram,room.almacenamiento,room.software,room.actualizar,room.liberar,room.cambiarTipo];
    rows.push([...criteria,'Resumen',...metrics]);
    for (const item of room.equipos) rows.push([...criteria,'Equipo',...metrics,item.id,item.codigo,item.nombre,item.puesto,item.estado,
      item.compatible ? 'Compatible' : item.motivos.length ? 'No disponible o incompatible' : 'Pendiente',
      item.motivos.join(' | '),item.pendientes.join(' | '),item.intervenciones.join(' | ')]);
  }
  return reportCSV(rows);
}

module.exports = { compareVersions, validateRequirements, compareClassrooms, comparisonCSV };
