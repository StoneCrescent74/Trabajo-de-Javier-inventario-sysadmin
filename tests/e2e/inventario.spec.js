const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { test, expect } = require('@playwright/test');

const password = 'PruebasE2E-123!';

function uniqueEmail(prefix) {
  return `${prefix}-${randomUUID()}@example.test`;
}

async function registerUser(page, email) {
  await page.goto('/registro');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Registrarme' }).click();
  await expect(page).toHaveURL(/\/login\?registered=1$/);
}

async function login(page, email) {
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/inventario$/);
}

async function registerAndLogin(page, email) {
  await registerUser(page, email);
  await login(page, email);
}

async function createAsset(page, name, ip) {
  await page.getByLabel('Nombre', { exact: true }).fill(name);
  await page.getByLabel('Dirección IP').fill(ip);
  await page.getByLabel('Sistema operativo').fill('Linux');
  await page.getByRole('button', { name: 'Añadir equipo' }).click();
  const row = page.locator('#asset-rows tr').filter({ hasText: name });
  await expect(row).toHaveCount(1);
  return row;
}

test('registra un usuario', async ({ page }) => {
  await registerUser(page, uniqueEmail('registro'));
});

test('inicia y cierra sesión', async ({ page }) => {
  const email = uniqueEmail('sesion');
  await registerUser(page, email);
  await login(page, email);

  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('protege el inventario cuando no hay sesión', async ({ page }) => {
  await page.goto('/inventario');
  await expect(page).toHaveURL(/\/login$/);
});

test('crea equipos y los conserva al recargar', async ({ page }) => {
  await registerAndLogin(page, uniqueEmail('persistencia'));
  const assetName = `equipo-${randomUUID()}`;

  await createAsset(page, assetName, '192.0.2.10');
  await page.reload();

  const row = page.locator('#asset-rows tr').filter({ hasText: assetName });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('192.0.2.10');
});

test('edita el estado sin cambiar la dirección IP', async ({ page }) => {
  await registerAndLogin(page, uniqueEmail('edicion'));
  const assetName = `equipo-${randomUUID()}`;
  const row = await createAsset(page, assetName, '192.0.2.10');

  await row.getByRole('button', { name: 'Editar' }).click();
  const ipInput = page.getByLabel('Dirección IP');
  await expect(ipInput).toHaveValue('192.0.2.10');
  await page.locator('#estado').selectOption('En mantenimiento');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(row).toContainText('En mantenimiento');
  await expect(row).toContainText('192.0.2.10');
});

test('elimina un equipo', async ({ page }) => {
  await registerAndLogin(page, uniqueEmail('eliminacion'));
  const assetName = `equipo-${randomUUID()}`;
  const row = await createAsset(page, assetName, '192.0.2.10');

  page.once('dialog', (dialog) => dialog.accept());
  await row.getByRole('button', { name: 'Eliminar' }).click();
  await expect(page.locator('#asset-rows tr').filter({ hasText: assetName })).toHaveCount(0);
});

test('descarga un CSV con los datos del inventario', async ({ page }) => {
  await registerAndLogin(page, uniqueEmail('csv'));
  const assetName = `equipo-${randomUUID()}`;
  const row = await createAsset(page, assetName, '192.0.2.10');

  await row.getByRole('button', { name: 'Editar' }).click();
  await expect(page.getByLabel('Dirección IP')).toHaveValue('192.0.2.10');
  await page.locator('#estado').selectOption('En mantenimiento');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(row).toContainText('En mantenimiento');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar CSV' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('inventario.csv');
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain('nombre,tipo,ip,sistema_operativo,estado');
  expect(csv).toContain(`${assetName},Servidor,192.0.2.10,Linux,En mantenimiento`);
});

test('aísla los equipos entre usuarios y bloquea operaciones cruzadas', async ({ page, browser }) => {
  const firstEmail = uniqueEmail('primero');
  const secondEmail = uniqueEmail('segundo');
  const firstAssetName = `equipo-primero-${randomUUID()}`;
  const secondAssetName = `equipo-segundo-${randomUUID()}`;

  await registerAndLogin(page, firstEmail);
  const firstAssetRow = await createAsset(page, firstAssetName, '192.0.2.10');
  const firstAssetId = await firstAssetRow.getAttribute('data-id');

  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  await registerAndLogin(secondPage, secondEmail);
  await expect(secondPage.locator('#asset-rows tr').filter({ hasText: firstAssetName })).toHaveCount(0);
  await createAsset(secondPage, secondAssetName, '198.51.100.20');
  await expect(secondPage.locator('#asset-rows tr').filter({ hasText: firstAssetName })).toHaveCount(0);

  const crossUserStatuses = await secondPage.evaluate(async (assetId) => {
    const body = JSON.stringify({
      nombre: 'Equipo ajeno',
      tipo: 'Servidor',
      direccion_ip: '192.0.2.99',
      sistema_operativo: 'Linux',
      estado: 'Activo',
    });
    const update = await fetch(`/api/activos/${assetId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body,
    });
    const deletion = await fetch(`/api/activos/${assetId}`, { method: 'DELETE' });
    return [update.status, deletion.status];
  }, firstAssetId);
  expect(crossUserStatuses).toEqual([404, 404]);

  await secondPage.getByRole('button', { name: 'Cerrar sesión' }).click();
  await secondContext.close();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await login(page, firstEmail);

  await expect(page.locator('#asset-rows tr').filter({ hasText: firstAssetName })).toHaveCount(1);
  await expect(page.locator('#asset-rows tr').filter({ hasText: secondAssetName })).toHaveCount(0);
  await expect(firstAssetRow).toContainText('192.0.2.10');
  await expect(firstAssetRow).not.toContainText('Equipo ajeno');
});
