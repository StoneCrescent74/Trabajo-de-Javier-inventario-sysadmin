import { describe, expect, it } from 'vitest';
import validation from '../../src/asset-validation.js';

const { validateAsset } = validation;

const validAsset = {
  nombre: 'Servidor de pruebas',
  tipo: 'Servidor',
  direccion_ip: '192.168.1.20',
  sistema_operativo: 'Linux',
  estado: 'Activo',
};

describe('validación de equipos del servidor', () => {
  it('acepta una dirección IP válida', () => {
    expect(validateAsset(validAsset)).toEqual(validAsset);
  });

  it('rechaza una dirección IP incorrecta', () => {
    expect(validateAsset({ ...validAsset, direccion_ip: '999.168.1.20' })).toBeNull();
  });

  it('rechaza campos obligatorios vacíos', () => {
    expect(validateAsset({ ...validAsset, nombre: '   ' })).toBeNull();
  });

  it('rechaza un estado incorrecto', () => {
    expect(validateAsset({ ...validAsset, estado: 'Disponible' })).toBeNull();
  });
});
it('rechaza fichas incoherentes', () => {
  for (const data of [{ ram_gb: -2 }, { edificio: 32 }, { software: 'Sin versión' }]) {
    expect(validateAsset({ ...validAsset, ...data })).toBeNull();
  }
});

it('admite equipos sin IP y rechaza valores que no son texto', () => {
  expect(validateAsset({...validAsset, direccion_ip:''})).toBeTruthy();
  expect(validateAsset({...validAsset, direccion_ip:null})).toBeTruthy();
  expect(validateAsset({...validAsset, direccion_ip:123})).toBeNull();
});

import security from '../../src/security.js';
import management from '../../src/management-validation.js';

describe('permisos y configuración', () => {
  it('limita las acciones de cada rol', () => {
    expect(security.can('Administrador','administrar')).toBe(true);
    expect(security.can('Tecnico','editar')).toBe(true);
    expect(security.can('Tecnico','archivar')).toBe(false);
    expect(security.can('Lector','exportar')).toBe(true);
    expect(security.can('Lector','editar')).toBe(false);
    expect(security.can('desconocido','consultar')).toBe(false);
  });
  it('rechaza secretos débiles y marcadores', () => {
    expect(security.validSecret('corto')).toBe(false);
    expect(security.validSecret('replace-with-a-random-secret-before-running')).toBe(false);
    expect(security.validSecret('x'.repeat(32))).toBe(true);
  });
  it('valida fechas reales, orden y entorno', () => {
    expect(management.validDate('2025-02-29')).toBe(false);
    expect(management.validDate('2028-02-29')).toBe(true);
    expect(management.validateManagement({fecha_compra:'2026-03-01',fin_garantia:'2025-01-01'},{})).toBeNull();
    expect(management.validateManagement({entorno:'otro'},{})).toBeNull();
  });
});

it('rechaza bases remotas y parámetros de conexión en pruebas', () => {
  const { spawnSync } = require('node:child_process');
  for (const url of ['postgres://example.org/inventario','postgres://127.0.0.1/inventario?host=example.org']) {
    const result = spawnSync(process.execPath,['-e',"require('./src/test-db-init').getDatabaseUrls()"],
      {env:{...process.env,DATABASE_URL:url,TEST_DATABASE_URL:'',NODE_ENV:'test'}});
    expect(result.status).not.toBe(0);
  }
});

import classrooms from '../../src/classroom-comparison.js';
const asir = {puestos:20,dias:90,ram:16,total:512,libre:0,tipo:'',virtualizacion:'',
  programas:[{nombre:'VirtualBox',minima:''}]};
const now = Date.parse('2026-12-17T10:00:00Z');
const equipment = (id, changes={}) => ({id,nombre:'PC '+id,puesto:id,tipo:'PC',estado:'Activo',
  verificado_en:new Date(now).toISOString(),ram_gb:16,almacenamiento_total_gb:512,
  software:'VirtualBox | 7.10',...changes});
const room = (id, count, changes={}) => ({id,nombre:'Aula '+id,filas:5,columnas:5,primer_puesto:1,
  equipos:Array.from({length:count},(_,i) => equipment(i+1)),...changes});

describe('comparación de aulas', () => {
  it('cubre el objetivo exacto y el excedente, limita el porcentaje y calcula el déficit', () => {
    const results = classrooms.compareClassrooms([room(3,10),room(1,20),room(2,22)],asir,now);
    expect(results.map(a => [a.id,a.disponibles,a.faltan,a.porcentaje])).toEqual([[2,22,0,100],[1,20,0,100],[3,10,10,50]]);
    expect(classrooms.compareClassrooms([room(3,10)],asir,now).every(a=>a.faltan > 0)).toBe(true);
  });
  it('excluye virtuales, archivados, inactivos y equipos sin puesto, y no duplica puestos', () => {
    const assets = [equipment(1),equipment(2,{puesto:1}),equipment(3,{tipo:'Máquina virtual'}),
      equipment(4,{archivado:true}),equipment(5,{estado:'Baja'}),equipment(6,{puesto:null})];
    const results = classrooms.compareClassrooms([room(1,0,{equipos:assets}),room(2,0,{filas:0,columnas:0,equipos:assets})],asir,now);
    expect(results[0].disponibles).toBe(1);
    expect(results[1].capacidad).toBeNull();
    expect(results[1].disponibles).toBeNull();
  });
  it('separa requisitos desconocidos, incompatible y capacidad total del espacio libre', () => {
    const settings = {...asir,libre:100,virtualizacion:'habilitada',tipo:'SSD NVMe'};
    const assets = [equipment(1,{ram_gb:null,virtualizacion:'desconocida',almacenamiento_libre_gb:null}),
      equipment(2,{verificado_en:'2025-01-01',almacenamiento_libre_gb:10,virtualizacion:'deshabilitada'})];
    const [result] = classrooms.compareClassrooms([room(1,0,{equipos:assets})],settings,now);
    expect(result.disponibles).toBe(0);
    expect(result.equipos[0].pendientes.join(' ')).toMatch(/RAM.*Espacio libre.*Virtualización desconocida/);
    expect(result.equipos[1].pendientes).toContain('Verificación ausente, caducada o inválida');
    expect(result.equipos[1].motivos).toContain('Virtualización deshabilitada');
    expect(result.liberar).toBe(1);
    expect(result.almacenamiento).toBe(0);
  });
  it('compara versiones por componentes y marca versiones opacas como pendientes', () => {
    expect(classrooms.compareVersions('7.9','7.10')).toBe(-1);
    expect(classrooms.compareVersions('7.10','7.9')).toBe(1);
    expect(classrooms.compareVersions('7.10','7.10.0')).toBe(0);
    expect(classrooms.compareVersions('7.10-beta','7.9')).toBeNull();
    const settings = {...asir,programas:[{nombre:'VirtualBox',minima:'7.10'},{nombre:'Firefox',minima:''}]};
    const assets = [equipment(1,{software:'VirtualBox | 7.10\nFirefox | ESR'}),
      equipment(2,{software:'VirtualBox | 7.10-beta\nFirefox | ESR'}),
      equipment(3,{software:'VirtualBox | 7.9'})];
    const [result] = classrooms.compareClassrooms([room(1,0,{equipos:assets})],settings,now);
    expect(result.disponibles).toBe(1);
    expect(result.equipos[1].pendientes[0]).toContain('Versión no comparable');
    expect(result.software).toBe(1);
    expect(result.actualizar).toBe(1);
  });
  it('prioriza el aula que cumple con menos equipos por intervenir y protege el CSV', () => {
    const withChanges = room(1,21);
    withChanges.equipos[20] = equipment(21,{ram_gb:8});
    const exact = room(2,20,{nombre:'=aula'});
    const sorted = classrooms.compareClassrooms([withChanges,exact],asir,now);
    expect(sorted[0].id).toBe(2);
    const csv = classrooms.comparisonCSV(asir,sorted,new Date(now).toISOString());
    expect(csv).toContain('"\'=aula"');
    expect(csv).toContain('RAM insuficiente');
    expect(csv).toContain('VirtualBox');
  });
});
