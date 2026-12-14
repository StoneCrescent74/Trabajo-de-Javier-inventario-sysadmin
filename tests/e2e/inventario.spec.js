const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { test, expect } = require('@playwright/test');

async function registerAndLogin(page, email, password) {
  await page.goto('/registro');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Registrarme' }).click();
  await expect(page).toHaveURL(/\/login\?registered=1$/);

  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/inventario$/);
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

test('registro, sesión, equipos, CSV y aislamiento entre usuarios', async ({ page, browser }) => {
  const suffix = randomUUID();
  const password = 'PruebasE2E-123!';
  const firstEmail = `primero-${suffix}@example.test`;
  const secondEmail = `segundo-${suffix}@example.test`;
  const firstAssetName = `equipo-primero-${suffix}`;
  const secondAssetName = `equipo-segundo-${suffix}`;

  await registerAndLogin(page, firstEmail, password);
  const firstAssetRow = await createAsset(page, firstAssetName, '192.0.2.10');
  const firstAssetId = await firstAssetRow.getAttribute('data-id');

  await firstAssetRow.getByRole('button', { name: 'Editar' }).click();
  const ipInput = page.getByLabel('Dirección IP');
  await expect(ipInput).toHaveValue('192.0.2.10');
  await page.locator('#estado').selectOption('En mantenimiento');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(firstAssetRow).toContainText('En mantenimiento');
  await expect(firstAssetRow).toContainText('192.0.2.10');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar CSV' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('inventario.csv');
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain('nombre,tipo,ip,sistema_operativo,estado');
  expect(csv).toContain(`${firstAssetName},Servidor,192.0.2.10,Linux,En mantenimiento`);

  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/inventario');
  await expect(page).toHaveURL(/\/login$/);

  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  await registerAndLogin(secondPage, secondEmail, password);
  const secondAssetRow = await createAsset(secondPage, secondAssetName, '198.51.100.20');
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
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(firstEmail);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/inventario$/);
  await expect(page.locator('#asset-rows tr').filter({ hasText: firstAssetName })).toHaveCount(1);
  await expect(page.locator('#asset-rows tr').filter({ hasText: secondAssetName })).toHaveCount(0);

  page.once('dialog', (dialog) => dialog.accept());
  await firstAssetRow.getByRole('button', { name: 'Eliminar' }).click();
  await expect(page.locator('#asset-rows tr').filter({ hasText: firstAssetName })).toHaveCount(0);
});