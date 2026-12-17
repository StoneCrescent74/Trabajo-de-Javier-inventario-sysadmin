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
