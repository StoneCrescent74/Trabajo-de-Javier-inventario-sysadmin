import csv from '../../src/csv.js';
import Papa from 'papaparse';
import { describe, expect, it } from 'vitest';
import filterAssets from '../../public/asset-filters.js';

const assets = [
  { nombre: 'Servidor web', estado: 'Activo' },
  { nombre: 'Servidor de copias', estado: 'En mantenimiento' },
  { nombre: 'Máquina virtual', estado: 'Activo' },
];

describe('filtro de equipos', () => {
  it('Todos devuelve todos los equipos', () => {
    expect(filterAssets(assets, 'Todos')).toEqual(assets);
  });

  it('Activo devuelve únicamente los equipos activos', () => {
    expect(filterAssets(assets, 'Activo')).toEqual([
      { nombre: 'Servidor web', estado: 'Activo' },
      { nombre: 'Máquina virtual', estado: 'Activo' },
    ]);
  });

  it('En mantenimiento devuelve únicamente los equipos en mantenimiento', () => {
    expect(filterAssets(assets, 'En mantenimiento')).toEqual([
      { nombre: 'Servidor de copias', estado: 'En mantenimiento' },
    ]);
  });
});
it('combina criterios y separa configuraciones por RAM', () => {
  const base = { edificio: 'A', planta: '1', espacio: 'Lab', sistema_operativo: 'Linux', estado: 'Activo' };
  const pcs = [8, 16, 16].map(ram_gb => ({ ...base, ram_gb }));
  expect(filterAssets(pcs, 'Activo', { hardware: '16', location: 'lab', os: 'linux' })).toHaveLength(2);
  expect([...filterAssets.groupRooms(pcs).get('A / 1 / Lab').profiles.values()]).toEqual([1, 2]);
});

it('busca por nombre o IP aunque no haya ubicación', () => {
  const pc = { nombre: 'Oficina', direccion_ip: '192.0.2.7' };
  for (const identity of ['oficina', '192.0.2.7']) {
    expect(filterAssets([pc], 'Todos', { identity })).toEqual([pc]);
  }
  expect(filterAssets([pc], 'Todos', { identity: '192.0.2.8' })).toEqual([]);
});

import preparation from '../../public/preparacion.js';
const { revision, evaluateAsset } = preparation;
const verified = { estado:'Activo', verificado_en:new Date().toISOString(), ram_gb:16, software:'VirtualBox | 7.1' };
const rules = { ram:16, program:'virtualbox', days:90 };
it('evalúa el límite de RAM y el nombre completo del programa', () => {
  expect(evaluateAsset(verified, rules).status).toBe('Cumple');
  expect(evaluateAsset(verified, {...rules, program:'Virtual'}).status).toBe('No cumple');
  expect(evaluateAsset({...verified, ram_gb:8}, rules).reason).toContain('RAM insuficiente');
});
it('separa desconocido, vencido y fallo comprobado', () => {
  expect(evaluateAsset({...verified, software:null},rules).status).toBe('Faltan datos');
  expect(evaluateAsset({...verified, verificado_en:null},rules).status).toBe('Faltan datos');
  expect(evaluateAsset({...verified, ram_gb:null, estado:'Baja'},rules).status).toBe('No cumple');
  expect(revision(verified,90,Date.parse(verified.verificado_en)+91*86400000)).toBe('Revisar');
});
it('protege fórmulas, comillas y caracteres españoles en el informe', () => {
  const result=csv.reportCSV([[' =1','A"ñ']]);
  expect(result.charCodeAt(0)).toBe(0xfeff);
  expect(Papa.parse(result,{delimiter:';',skipEmptyLines:true}).data[0]).toEqual(["' =1",'A"ñ']);
});

it('filtra por RAM mínima, almacenamiento, serie y código de inventario', () => {
  const unknown = { nombre:'Sin RAM', almacenamiento:'SSD', serie:'AB09', codigo_inventario:'PC09' };
  const expected = { ...unknown, nombre:'PC', ram_gb:16 };
  const other = { ...expected, almacenamiento:'HDD' };
  expect(filterAssets([unknown,expected,other],'Todos',{ram:'16',storage:'ssd',serial:'ab09',code:'pc09'})).toEqual([expected]);
});

it('separa categorías exactas del panel y conserva los filtros combinados',()=>{
  const rows=[{espacio:'Aula 1',ram_gb:8},{espacio:'Aula 10',ram_gb:16},{espacio:'Aula 1',ram_gb:32}];
  expect(filterAssets(rows,'Todos',{grupo:'lugar',valor:'Aula 1',ram:16})).toEqual([rows[2]]);
  expect(filterAssets(rows,'Todos',{grupo:'memoria',valor:'8 GB'})).toEqual([rows[0]]);
  expect(filterAssets(rows,'Todos',{grupo:'__proto__'})).toEqual([]);
});
