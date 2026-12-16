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
