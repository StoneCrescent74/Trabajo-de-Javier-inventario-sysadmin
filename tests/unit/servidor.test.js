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
  for (const data of [{ ram_gb: -2 }, { edificio: 'A' }, { software: 'Sin versión' }]) {
    expect(validateAsset({ ...validAsset, ...data })).toBeNull();
  }
});
