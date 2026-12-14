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