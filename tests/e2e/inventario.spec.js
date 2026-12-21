const Papa = require('papaparse');
const parseCSV = source => Papa.parse(source,{header:true,delimiter:';',skipEmptyLines:true}).data;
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
  if (!await page.locator('#ficha').isVisible()) await page.locator('.tabs a[href="#ficha"]').click();
  await page.getByLabel('Nombre', { exact: true }).fill(name);
  await page.locator('#tipo').selectOption('Servidor');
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
  const oldCookie=(await page.context().cookies()).find(c=>c.name==='inventario.sid');
  expect(oldCookie.httpOnly).toBe(true);
  expect(oldCookie.sameSite).toBe('Lax');
  await page.goto('/login');
  await login(page,email);
  const newCookie=(await page.context().cookies()).find(c=>c.name==='inventario.sid');
  expect(newCookie.value).not.toBe(oldCookie.value);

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
  await row.locator('.secondary-actions summary').click();
  await row.getByRole('button', { name: 'Archivar' }).click();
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
  expect(download.suggestedFilename()).toMatch(/^inventario-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile(await download.path(), 'utf8');
  expect(parseCSV(csv)).toEqual([expect.objectContaining({Equipo:assetName,'Tipo de equipo':'Servidor',
    'Dirección IP':'192.0.2.10','Sistema operativo':'Linux','Estado operativo':'En mantenimiento'})]);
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
      estado: 'Activo', version: 1,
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
  for (const action of ['restaurar','verificar']) {
    const response = await secondPage.request.post('/api/activos/' + firstAssetId + '/' + action, { headers:{Origin:new URL(secondPage.url()).origin} });
    expect(response.status()).toBe(404);
  }

  await secondPage.getByRole('button', { name: 'Cerrar sesión' }).click();
  await secondContext.close();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await login(page, firstEmail);

  await expect(page.locator('#asset-rows tr').filter({ hasText: firstAssetName })).toHaveCount(1);
  await expect(page.locator('#asset-rows tr').filter({ hasText: secondAssetName })).toHaveCount(0);
  await expect(firstAssetRow).toContainText('192.0.2.10');
  await expect(firstAssetRow).not.toContainText('Equipo ajeno');
});

test('traslado y ampliación con el mismo identificador', async ({ page }) => {
  await registerAndLogin(page, uniqueEmail('aula'));
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.locator('#asset-form').getByLabel('Edificio').fill('Norte');
  await page.locator('#asset-form').getByLabel('Planta').fill('0');
  await page.locator('#asset-form').getByLabel('Aula o sala').fill('101');
  await page.getByLabel('RAM (GB)').fill('8');
  await page.locator('textarea[name=software]').fill('Firefox | 128');
  const row = await createAsset(page, 'PC01', '192.0.2.42');
  const id = await row.getAttribute('data-id');
  await row.getByText('Editar').click();
  await expect(page.locator('#asset-form [name=espacio]')).toHaveValue('101');
  await page.locator('#asset-form [name=espacio]').fill('102');
  await page.locator('[name=ram_gb]').fill('16');
  await page.getByText('Guardar cambios').click();
  await expect(row).toContainText('102');
  await expect(row).toHaveAttribute('data-id', id);
  await row.locator('.secondary-actions summary').click();
  await row.getByText('Historial').click();
  await expect(page.locator('#history')).toContainText('espacio: 101 → 102');
  await expect(page.locator('#history')).toContainText('ram_gb: 8 → 16');
  const csv = await page.request.get('/api/activos/exportar');
  expect(parseCSV(await csv.text())[0]).toMatchObject({'Software instalado':'Firefox | 128',Edificio:'Norte',Planta:'0','Aula o sala':'102'});
});

test('reutiliza una sala y compara dos perfiles', async ({ page }) => {
  await registerAndLogin(page, uniqueEmail('perfiles'));
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.locator('#asset-form').getByLabel('Edificio').fill('Sur');
  await page.locator('#asset-form').getByLabel('Planta').fill('1');
  await page.locator('#asset-form [name=espacio]').fill('Lab');
  await createAsset(page, 'Uno', '192.0.2.1');
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.locator('#reuse').selectOption({ label: 'Sur / 1 / Lab' });
  await page.getByLabel('RAM (GB)').fill('32');
  await createAsset(page, 'Dos', '192.0.2.2');
  await page.getByText('Distribución y comparación por ubicación').click();
  await expect(page.locator('#rooms p')).toHaveCount(2);
  await page.locator('#advanced').click();
  await page.getByLabel('Hardware o serie').fill('32');
  await expect(page.locator('#rooms p')).toHaveCount(1);
  await expect(page.locator('#asset-rows')).toContainText('Dos');
});

test('el asistente consulta un CSV local y permite descartarlo', async ({ page }) => {
  await registerAndLogin(page, uniqueEmail('chat'));
  await page.locator('#launcher').click();
  await page.locator('#csv-file').setInputFiles({
    name: 'aula.csv', mimeType: 'text/csv',
    buffer: Buffer.from('nombre;ram_gb;software\nUno;8;"A | 1\nB | 2"\nDos;16;C | 1'),
  });
  await expect(page.locator('#source')).toContainText('aula.csv');
  await page.locator('#question').fill('¿Cuáles tienen menos de 16 GB?');
  await page.locator('#question').press('Enter');
  await expect(page.locator('#messages')).toContainText('1 coincidencia. Uno');
  await page.locator('#clear-chat').click();
  await expect(page.locator('#messages')).toBeEmpty();
  await expect(page.locator('#source')).toContainText('Inventario');
});

test('permite escribir solo la ubicación, copiarla y dejarla vacía', async ({ page }) => {
  await registerAndLogin(page, uniqueEmail('oficina'));
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.locator('#asset-form [name=edificio]').fill('Oficina central');
  const row = await createAsset(page, 'Equipo A', '192.0.2.5');
  await expect(row).toContainText('Oficina central');
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.locator('#reuse').selectOption({ label: 'Oficina central' });
  await expect(page.locator('#asset-form [name=edificio]')).toHaveValue('Oficina central');
  await page.locator('#clear-location').click();
  const second = await createAsset(page, 'Equipo B', '192.0.2.6');
  await expect(second).toContainText('Sin ubicación');
  await second.getByText('Editar').click();
  await expect(page.locator('#nombre')).toHaveValue('Equipo B');
  await page.locator('#asset-form [name=espacio]').fill('Taller');
  await page.getByText('Guardar cambios').click();
  await expect(second).toContainText('Taller');
  await page.locator('[name=location]').fill('Taller');
  await expect(row).toHaveCount(0);
});

test('el selector de ubicación respeta su columna en escritorio y móvil', async ({ page }) => {
  await registerAndLogin(page, uniqueEmail('ancho'));
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.locator('#reuse').evaluate(select => select.add(new Option('Edificio '.repeat(15))));
  for (const width of [1440, 900, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const select = await page.locator('#reuse').boundingBox();
    const button = await page.locator('#clear-location').boundingBox();
    expect(select.x + select.width).toBeLessThanOrEqual(width);
    expect(select.x + select.width <= button.x || select.y + select.height <= button.y).toBe(true);
  }
});

test('sugiere país, región y localidad, persiste y exporta la ubicación', async ({page}) => {
  await registerAndLogin(page, uniqueEmail('geo'));
  await page.locator('.tabs a[href="#ficha"]').click();
  const country = page.locator('#asset-form [name=pais]');
  await country.fill('E');
  await expect(page.locator('#paises option[value="España"]')).toHaveCount(1);
  await country.fill('España');
  await expect(page.locator('#regiones option[value="Andalucía"]')).toHaveCount(1);
  await page.locator('#asset-form [name=region]').fill('Andalucía');
  await page.locator('#asset-form [name=localidad]').fill('Sev');
  await expect(page.locator('#localidades option[value="Sevilla"]')).toHaveCount(1);
  await page.locator('#asset-form [name=localidad]').fill('Sevilla');
  const row = await createAsset(page, 'PC-SUR', '192.0.2.77');
  await page.reload();
  await expect(row).toContainText('España / Andalucía / Sevilla');
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.locator('#reuse').selectOption({label:'España / Andalucía / Sevilla'});
  await expect(country).toHaveValue('España');
  await country.fill('Portugal');
  await page.locator('.tabs a[href="#equipos"]').click();
  await expect(page.locator('#asset-form [name=localidad]')).toHaveValue('');
  await row.getByText('Editar').click();
  await expect(country).toHaveValue('España');
  await page.locator('#asset-form [name=localidad]').fill('Córdoba');
  await page.getByText('Guardar cambios').click();
  await expect(row).toContainText('Córdoba');
  const csv = await page.request.get('/api/activos/exportar');
  expect(parseCSV(await csv.text())[0]).toMatchObject({País:'España',Región:'Andalucía',Localidad:'Córdoba'});
  await row.locator('.secondary-actions summary').click();
  await row.getByText('Historial').click();
  await expect(page.locator('#history')).toContainText('localidad: Sevilla → Córdoba');
});

test('importación, verificación, preparación y recuperación', async ({page}) => {
  await registerAndLogin(page, uniqueEmail('verificar'));
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.locator('.tabs a[href="#importar"]').click();
  if(!await page.locator('#import').evaluate(el=>el.open)) await page.locator('#import summary').click();
  const upload = data => page.locator('#json-file').setInputFiles({
    name:'equipo.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(data)),
  });
  await upload({nombre:'Prueba', usuario_id:5});
  await expect(page.locator('#form-feedback')).toContainText('no válido');
  await upload({ nombre:'Mesa-4', sistema_operativo:'Linux', ram_gb:16, software:'VirtualBox | 7.1' });
  await expect(page.locator('#nombre')).toHaveValue('Mesa-4');
  await page.locator('#asset-form [name=espacio]').fill('B201');
  await page.locator('#tipo').selectOption('PC');
  await page.locator('#submit-asset').click();
  const row = page.locator('#asset-rows tr').filter({hasText:'Mesa-4'});
  await expect(row).toContainText('Sin asignar');
  await page.locator('.tabs a[href="#informe"]').click();
  await page.locator('#scope').selectOption('B201');
  await page.locator('#program').fill('VirtualBox');
  await expect(page.locator('#results')).toContainText('Faltan datos');
  page.on('dialog', d=>d.accept());
  await page.locator('.tabs a[href="#equipos"]').click();
  await row.locator('.secondary-actions summary').click();
  await row.getByText('Verificar',{exact:true}).click();
  await expect(page.locator('#results')).toContainText('Cumple');
  await page.locator('.tabs a[href="#informe"]').click();
  const download=page.waitForEvent('download');
  await page.locator('#save-report').click();
  expect(parseCSV(await readFile(await (await download).path(),'utf8'))).toEqual([
    expect.objectContaining({Equipo:'Mesa-4',Destino:'B201',Resultado:'Cumple'})]);
  await page.locator('.tabs a[href="#equipos"]').click();
  await row.getByText('Ficha').click();
  await expect(page.locator('#history')).toContainText('Vigente');
  await page.locator('#history button').click();
  await row.getByText('Editar').click();
  await expect(page.locator('#submit-asset')).toHaveText('Guardar cambios');
  await page.locator('[name=ram_gb]').fill('8');
  await page.locator('#submit-asset').click();
  await expect(row).toContainText('Sin verificar');
  await expect(page.locator('#results')).toContainText('No cumple');
  await page.locator('.tabs a[href="#equipos"]').click();
  await row.locator('.secondary-actions summary').click();
  await row.getByText('Archivar').click();
  await expect(row).toHaveCount(0);
  await page.locator('.tabs a[href="#archivo"]').click();
  await page.getByText('Restaurar',{exact:true}).click();
  await page.locator('.tabs a[href="#equipos"]').click();
  await expect(row).toContainText('Mesa-4');
  await row.locator('.secondary-actions summary').click();
  await row.getByText('Historial').click();
  await expect(page.locator('#history')).toContainText('Verificación confirmada');
});

test('rechaza IP duplicada y exporta fórmulas como texto', async ({page}) => {
  await registerAndLogin(page, uniqueEmail('formula'));
  const first=await createAsset(page, '=1+2', '192.0.2.41');
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.getByLabel('Nombre', {exact:true}).fill('@dato');
  await page.locator('#tipo').selectOption('PC');
  await page.getByLabel('Dirección IP').fill('192.0.2.41');
  await page.getByLabel('Sistema operativo').fill('Linux');
  await page.getByRole('button', {name:'Añadir equipo'}).click();
  await expect(page.locator('#form-feedback')).toContainText('Ya existe');
  await page.getByLabel('Dirección IP').fill('192.0.2.42');
  await page.getByRole('button', {name:'Añadir equipo'}).click();
  await expect(first).toBeVisible();
  const csv=await (await page.request.get('/api/activos/exportar')).body();
  expect(csv.subarray(0,3).toString('hex')).toBe('efbbbf');
  expect(csv.toString()).toContain("'=1+2");
  expect(csv.toString()).toContain("'@dato");
  await page.locator('#revision').selectOption('Vigente');
  await expect(first).toHaveCount(0);
  await page.locator('#clear').click();
  await expect(first).toBeVisible();
});

test('cambia las tres selecciones sin borrar y conserva el borrador', async ({page}) => {
  await registerAndLogin(page, uniqueEmail('listas'));
  await page.getByRole('link',{name:'Nueva ficha'}).click();
  await expect(page.locator('#equipos')).toBeHidden();
  async function pick(field, name) {
    await page.locator('#asset-form [name='+field+']').click();
    await page.locator('#choices-'+field).getByRole('option',{name,exact:true}).click();
    await expect(page.locator('#asset-form [name='+field+']')).toHaveValue(name);
  }
  await pick('pais','Belice');
  await pick('pais','Portugal');
  await pick('pais','España');
  await pick('region','Canarias');
  await pick('region','Andalucía');
  await pick('localidad','Alameda');
  await pick('localidad','Albolote');
  await page.getByRole('link',{name:'Preparación'}).click();
  await expect(page.locator('#ficha')).toBeHidden();
  await page.goBack();
  await expect(page.locator('#asset-form [name=localidad]')).toHaveValue('Albolote');
});

test('la burbuja conserva la conversación y se cierra con Escape en móvil', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await registerAndLogin(page, uniqueEmail('burbuja'));
  await expect(page.locator('#startup')).toBeHidden();
  await expect(page.locator('#panel')).toBeVisible();
  await expect(page.locator('#dashboard')).not.toHaveText('Cargando indicadores…');
  await page.locator('#launcher').click();
  await page.locator('#quick button').first().click();
  await expect(page.locator('#messages')).toContainText('Resumen');
  await page.keyboard.press('Escape');
  await expect(page.locator('#bot')).toBeHidden();
  await page.locator('#launcher').click();
  await expect(page.locator('#bot')).toBeVisible();
  await expect(page.locator('#messages')).toContainText('Resumen');
  const box=await page.locator('#bot').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x+box.width).toBeLessThanOrEqual(390);
  await page.locator('#close-chat').click();
  await expect(page.locator('#bot')).toBeHidden();
});

test('administra lectores y limita su interfaz', async ({page}) => {
  await registerAndLogin(page, uniqueEmail('administrador'));
  await page.locator('.tabs a[href="#administracion"]').click();
  const email=uniqueEmail('lector');
  await page.locator('#member-form [name=email]').fill(email);
  await page.locator('#member-form [name=password]').fill(password);
  await page.locator('#member-form [name=rol]').selectOption('Lector');
  await page.getByRole('button',{name:'Crear usuario'}).click();
  await expect(page.locator('#members')).toContainText(email);
  await page.getByRole('button',{name:'Cerrar sesión'}).click();
  await login(page,email);
  await expect(page.locator('#identity')).toContainText('Lector');
  await expect(page.locator('.tabs a[href="#ficha"]')).toBeHidden();
  await expect(page.locator('.tabs a[href="#administracion"]')).toBeHidden();
  await expect(page.getByRole('button',{name:'Descargar CSV'})).toBeVisible();
  const denied=await page.request.get('/api/usuarios');
  expect(denied.status()).toBe(403);
});

test('configura un aula, previsualiza un traslado y conserva el puesto al recargar', async ({ page }) => {
  await registerAndLogin(page, uniqueEmail('puestos'));
  const asset = await createAsset(page, 'Equipo para 201', '192.0.2.201');
  const id = await asset.getAttribute('data-id');
  await page.locator('.tabs a[href="#ubicaciones"]').click();
  const editor = page.locator('#location-editor');
  await expect(editor.getByLabel('País')).toHaveAttribute('list', 'paises');
  await expect(editor.getByLabel('Región')).toHaveAttribute('list', 'regiones');
  await expect(editor.getByLabel('Localidad')).toHaveAttribute('list', 'localidades');
  await expect(page.locator('#paises option').first()).toHaveAttribute('value', 'España');
  await editor.getByLabel('País').fill('España');
  await expect(page.locator('#regiones option[value="Andalucía"]')).toHaveCount(1);
  await editor.getByLabel('Región').fill('Andalucía');
  await editor.getByLabel('Localidad').fill('Cór');
  await expect(page.locator('#localidades option[value="Córdoba"]')).toHaveCount(1);
  await editor.getByLabel('País').fill('');
  await editor.getByLabel('Aula o sala').fill('201');
  await editor.getByLabel('Filas').fill('2');
  await editor.getByLabel('Columnas').fill('2');
  await editor.getByLabel('Primer número').fill('10');
  await editor.getByRole('button', {name:'Guardar ubicación'}).click();
  await expect(page.locator('#location-capacity')).toContainText('4 libres');
  const form = page.locator('#move-form');
  await form.getByRole('combobox', {name:'Equipo', exact:true}).selectOption(id);
  await form.getByRole('combobox', {name:'Destino'}).selectOption({label:'201'});
  await form.getByRole('combobox', {name:'Puesto', exact:true}).selectOption('1');
  await form.getByLabel('Motivo').fill('Preparar el aula');
  await form.getByRole('button',{name:'Previsualizar'}).click();
  await expect(page.locator('#move-preview')).toContainText('Puesto 10');
  await expect(page.locator('#location-capacity')).toContainText('4 libres');
  await form.getByRole('button',{name:'Confirmar traslado'}).click();
  await expect(page.locator('#location-grid')).toContainText('Puesto 10 · Equipo para 201');
  await page.reload();
  await page.locator('#location-choice').selectOption({label:'201'});
  await expect(page.locator('#location-capacity')).toContainText('3 libres');
  await expect(page.locator('#location-grid')).toContainText('Puesto 10 · Equipo para 201');
  await page.locator('.tabs a[href="#equipos"]').click();
  await asset.locator('.secondary-actions summary').click();
  await asset.getByRole('button',{name:'Historial'}).click();
  await expect(page.locator('#history')).toContainText('Preparar el aula');
});

test('compara el caso ASIR de 20 puestos y descarga sus datos técnicos', async ({page}) => {
  await registerAndLogin(page, uniqueEmail('comparador'));
  const headers = {Origin:new URL(page.url()).origin};
  const post = (url,data) => page.request.post(url,{headers,data});
  const room = await post('/api/ubicaciones',{espacio:'ASIR 20',filas:4,columnas:5,primer_puesto:1});
  expect(room.status()).toBe(201);
  const {id:location} = await room.json();
  await post('/api/ubicaciones',{espacio:'Aula anterior',filas:0,columnas:0,primer_puesto:1});
  const moves = [];
  for (let i=1;i<=20;i++) {
    const created = await post('/api/activos',{nombre:'ASIR-'+i,tipo:'PC',estado:'Activo',sistema_operativo:'Linux',
      ram_gb:16,almacenamiento_total_gb:512,software:'VirtualBox | 7.10'});
    expect(created.status()).toBe(201);
    const asset = await created.json();
    moves.push({id:asset.id,version:asset.version,ubicacion_id:location,puesto:i});
  }
  expect((await post('/api/traslados',{equipos:moves})).status()).toBe(200);
  for (const {id} of moves) expect((await post('/api/activos/'+id+'/verificar')).status()).toBe(204);
  await page.reload();
  await page.locator('.tabs a[href="#informe"]').click();
  await page.getByRole('button',{name:'Cargar caso ASIR'}).click();
  await page.getByRole('button',{name:'Comparar aulas'}).click();
  await expect(page.locator('#comparison-summary')).toContainText('Primera opción: ASIR 20');
  await expect(page.locator('#comparison-results')).toContainText('100 %');
  await expect(page.locator('#comparison-results')).toContainText('Desconocida');
  await page.getByText('ASIR 20 · Ver detalles',{exact:true}).click();
  await page.getByRole('button',{name:'ASIR-1 · Ficha',exact:true}).click();
  await expect(page.locator('#history')).toContainText('512 GB');
  await page.locator('#history button').click();
  const download = page.waitForEvent('download');
  await page.getByRole('button',{name:'Descargar comparación CSV'}).click();
  const csv = await readFile(await (await download).path(),'utf8');
  const records = parseCSV(csv);
  expect(records).toContainEqual(expect.objectContaining({Aula:'ASIR 20',Registro:'Resumen',Programas:'VirtualBox',
    'Puestos compatibles y disponibles':'20','Puestos que faltan':'0'}));
  expect(records).toContainEqual(expect.objectContaining({Equipo:'ASIR-20',Resultado:'Compatible'}));
  await page.getByRole('button',{name:'Limpiar requisitos'}).click();
  await expect(page.locator('#comparison-results')).toBeEmpty();
});

test('persiste una reparación y una licencia tras recargar', async ({page}) => {
  await registerAndLogin(page, uniqueEmail('mantenimiento'));
  const asset = await createAsset(page, 'PC de reparación', '192.0.2.204');
  await asset.locator('.secondary-actions summary').click();
  await asset.getByRole('button',{name:'Reparaciones'}).click();
  await page.getByRole('button',{name:'Nueva intervención'}).click();
  const dialog=page.locator('#operations-dialog');
  await dialog.getByLabel('Título').fill('Revisar alimentación');
  await dialog.getByLabel('Mantiene el equipo fuera de servicio').check();
  await dialog.getByRole('button',{name:'Guardar',exact:true}).click();
  await expect(page.locator('#operations-results')).toContainText('Revisar alimentación');
  await page.reload();
  await expect(page.locator('#operations-results')).toContainText('Revisar alimentación');
  await page.locator('#operations-results').getByRole('button',{name:'Editar'}).click();
  await dialog.getByLabel('Estado').selectOption('Resuelta');
  await dialog.getByRole('button',{name:'Guardar',exact:true}).click();
  await expect(page.locator('#operations-results')).toContainText('Resuelta');
  await page.locator('#operations-results').getByRole('button',{name:'Historial'}).click();
  await expect(dialog).toContainText('Pendiente → Resuelta');
  await dialog.getByRole('button',{name:'Cerrar'}).click();
  await page.getByRole('button',{name:'Licencias',exact:true}).click();
  await page.getByRole('button',{name:'Registrar licencia'}).click();
  await dialog.getByLabel('Producto').fill('Herramienta local');
  await dialog.getByLabel('Plazas adquiridas').fill('1');
  await dialog.getByRole('button',{name:'Guardar',exact:true}).click();
  await expect(page.locator('#operations-results')).toContainText('Herramienta local');
  await page.getByRole('button',{name:'Asignar equipo'}).click();
  await dialog.getByRole('button',{name:'Guardar',exact:true}).click();
  await expect(page.locator('#operations-results')).toContainText('PC de reparación');
  await page.reload();
  await page.getByRole('button',{name:'Licencias',exact:true}).click();
  await expect(page.locator('#operations-results')).toContainText('PC de reparación');
});

test('revisa una mejora de hardware y descarga solo el aula filtrada', async ({page}) => {
  await registerAndLogin(page, uniqueEmail('importacion'));
  const origin=new URL(page.url()).origin;
  const create=(data)=>page.request.post('/api/activos',{headers:{Origin:origin},data});
  const fixture={nombre:'PC de Álvaro',tipo:'PC',estado:'Activo',sistema_operativo:'Windows 11',
    serie:'ASIR-480-J',ram_gb:8,almacenamiento_total_gb:256,espacio:'Aula Ñ',responsable:'Álvaro'};
  const created=await create(fixture);
  expect(created.status()).toBe(201);
  const original=await created.json();
  expect((await create({...fixture,nombre:'PC externo',serie:'ASIR-490-X',espacio:'Otro lugar'})).status()).toBe(201);
  await page.reload();
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.locator('.tabs a[href="#importar"]').click();
  if(!await page.locator('#import').evaluate(el=>el.open)) await page.locator('#import summary').click();
  await page.locator('#json-file').setInputFiles({
    name:'equipo.json',mimeType:'application/json',buffer:Buffer.from('\uFEFF'+JSON.stringify({
      nombre:'Nombre del recolector',tipo:'PC',serie:'ASIR-480-J',ram_gb:16,almacenamiento_total_gb:512,
      sistema_operativo:'Windows 11',gpu:''})),
  });
  await expect(page.locator('#import-match')).toContainText('PC de Álvaro');
  await expect(page.locator('#import-rows')).toContainText('256');
  await expect(page.locator('#import-rows')).toContainText('512');
  await page.getByRole('checkbox',{name:'Aplicar RAM (GB)',exact:true}).check();
  await page.getByRole('checkbox',{name:'Aplicar Capacidad total (GB)',exact:true}).check();
  await expect(page.getByRole('checkbox',{name:'Aplicar GPU',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Confirmar actualización'}).click();
  await expect(page.locator('#list-feedback')).toContainText('Actualización registrada');
  const asset = page.locator('#asset-rows tr').filter({hasText:'PC de Álvaro'});
  await expect(asset).toHaveAttribute('data-id',String(original.id));
  await asset.locator('.secondary-actions summary').click();
  await asset.getByRole('button',{name:'Historial'}).click();
  await expect(page.locator('#history')).toContainText('Importación JSON · Autor usuario #');
  await expect(page.locator('#history')).toContainText('ram_gb: 8 → 16');
  await page.locator('#history button').click();
  await page.getByLabel('Filtrar por lugar').fill('Aula Ñ');
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exportar resultados filtrados'}).click();
  const file=await download;
  expect(file.suggestedFilename()).toMatch(/^filtrados-/);
  const bytes=await readFile(await file.path());
  expect(bytes.subarray(0,3).toString('hex')).toBe('efbbbf');
  expect(parseCSV(bytes.toString('utf8'))).toEqual([expect.objectContaining({Equipo:'PC de Álvaro',
    'RAM (GB)':'16','Capacidad total (GB)':'512','Aula o sala':'Aula Ñ',Responsable:'Álvaro'})]);
});

test('panel vacío y accesos rápidos limitados por rol',async({page,baseURL})=>{
  await registerAndLogin(page,uniqueEmail('roles'));
  await expect(page.locator('#dashboard')).toContainText('Sin equipos en el inventario');
  await page.locator('#quick-links a[href="#ficha"]').click();
  await expect(page.locator('#asset-form')).toBeVisible();
  await expect(page.locator('#tipo')).toHaveValue('');
  await evidence(page,'nueva-ficha','#ficha');
  await createAsset(page,'PC de soporte','192.0.2.11');
  for(const rol of ['Tecnico','Lector']) {
    const email=uniqueEmail(rol);
    if(rol==='Tecnico'){
      for(const [role,mail] of [['Tecnico',email],['Lector','lector-'+email]]) {
        const response=await page.request.post('/api/usuarios',{headers:{Origin:baseURL},data:{email:mail,password,rol:role}});
        expect(response.status()).toBe(201);
      }
      await page.getByRole('button',{name:'Cerrar sesión'}).click();
      await login(page,email);
    }
    await expect(page.locator('#identity')).toContainText(rol);
    await expect(page.locator('.metrics strong').first()).toHaveText('1');
    await expect(page.locator('#quick-links a[href="#ficha"]')).toHaveCount(rol==='Lector'?0:1);
    await expect(page.locator('#sidebar [data-admin]:visible')).toHaveCount(0);
    if(rol==='Tecnico'){
      await page.locator('#quick-links a[href*="nueva"]').click();
      await expect(page.locator('#operations-dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'Cerrar sesión'}).click();
      await login(page,'lector-'+email);
    } else {
      await page.goto('/inventario#importar');
      await expect(page.locator('#panel')).toBeVisible();
      await expect(page.locator('#quick-links a')).toHaveCount(1);
    }
  }
});

test('panel, filtros exactos, ficha y CSV coinciden con más de una página',async({page,baseURL})=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await registerAndLogin(page,uniqueEmail('metricas'));
  const post=async(path,data)=>{
    const response=await page.request.post('/api/'+path,{headers:{Origin:baseURL},data});
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  for(let i=0;i<15;i++){
    const a=await post('activos',{nombre:'Nodo-'+i,tipo:'PC',estado:'Activo',sistema_operativo:'Linux',espacio:i<14?'Red':'Red 2'});
    if(!i) await post('operaciones/intervenciones',{titulo:'Reparación',activo_id:a.id,estado:'Pendiente',
      clase:'Avería',prioridad:'Urgente',fecha:'2026-01-02',fuera_servicio:true,coste_real:'10.01'});
  }
  await post('operaciones/certificados',{nombre:'VPN',dominio:'vpn.example.test',vencimiento:'2000-01-01'});
  await page.reload();
  await expect(page.locator('.metrics strong')).toHaveText(['15','14','1','0','15','1']);
  await page.locator('.metrics a').nth(2).click();
  await expect(page.locator('#matches')).toHaveText('1 de 15');
  await page.goBack();
  await page.locator('.chart a').filter({has:page.getByText('Red',{exact:true})}).click();
  await expect(page.locator('#matches')).toHaveText('14 de 15');
  await page.locator('#asset-rows .secondary-actions summary').first().click();
  await evidence(page,'inventario-auditado','#equipos');
  await page.locator('#asset-rows .secondary-actions summary').first().click();
  for(const size of ['25','50','100']) {await page.locator('#asset-page-size').selectOption(size);await expect(page.locator('#asset-rows tr:visible')).toHaveCount(14);}
  await page.locator('#asset-page-size').selectOption('12');
  await expect(page.locator('#asset-rows tr:visible')).toHaveCount(12);
  await page.locator('#equipos .pager').getByText('Siguiente').click();
  await page.locator('#asset-rows tr:visible [data-action=detail]').first().click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#asset-rows tr:visible')).toHaveCount(2);
  const download=page.waitForEvent('download');
  await page.click('#export-filtered');
  expect(parseCSV(await readFile(await (await download).path(),'utf8'))).toHaveLength(14);
  await page.fill('#search [name=identity]','Nodo-13');
  await page.reload();
  await expect(page.locator('#matches')).toHaveText('1 de 15');
  await page.locator('.tabs a[href="#panel"]').click();
  await page.locator('#dashboard a').filter({hasText:'Urgentes abiertas'}).click();
  await expect(page.locator('#operations-results')).toContainText('Reparación');
  await expect(page.locator('#operations-filters [name=prioridad]')).toHaveValue('Urgente');
  await page.goBack();
  await page.locator('[aria-label="Certificado · Caducado · 1"]').click();
  await expect(page.locator('#operations-results tbody tr')).toHaveCount(1);
  await expect(page.locator('#operations-results')).toContainText('VPN');
  expect(errors).toEqual([]);
});

test('navegación por teclado y menú adaptable en seis resoluciones',async({page})=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await registerAndLogin(page,uniqueEmail('responsive'));
  await createAsset(page,'PC-móvil','192.0.2.39');
  for(const [width,height] of [[1920,1080],[1366,768],[1280,720],[768,1024],[390,844],[360,800]]){
    await page.setViewportSize({width,height});
    const menu=page.locator('#menu');
    const nav=page.locator('#sidebar');
    if(width<=960){
      await menu.click();
      await expect(nav).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(nav).toBeHidden();
    }
    for(const id of ['panel','equipos','ficha','ubicaciones','operaciones','informe','administracion']){
      if(width<=960) await menu.click();
      await nav.locator('a[href="#'+id+'"]').click();
      await expect(page.locator('#'+id)).toBeVisible();
      if(width<=960) await expect(nav).toBeHidden();
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth),{message:id+' '+width}).toBeLessThanOrEqual(width);
    }
  }
  await page.fill('#global input','móvil');
  await page.press('#global input','Enter');
  await expect(page.locator('#matches')).toHaveText('1 de 1');
  expect(errors).toEqual([]);
});

async function evidence(page,name,selector){
  if(!process.env.EVIDENCIAS_7) return;
  for(const [width,height] of [[1366,768],[390,844]]){
    await page.setViewportSize({width,height});
    if(selector) await page.locator(selector).evaluate(node=>node.scrollIntoView({block:'center'}));
    await page.mouse.move(0,0);
    await page.waitForTimeout(100);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const capture=width===390 && selector!=='header'?page.locator(selector):page;
    await capture.screenshot({path:process.env.EVIDENCIAS_7+'/'+name+'-'+width+'.png'});
  }
  await page.setViewportSize({width:1366,height:768});
}

test('fase 7 · CSV mixto, confirmación y descargas filtradas',async({page})=>{
  await registerAndLogin(page,uniqueEmail('lotes'));
  await page.locator('.tabs a[href="#importar"]').click();
  const data='Equipo;Tipo de equipo;Estado operativo;Sistema operativo;RAM (GB);Código de inventario;Fecha de compra;Fin de garantía\r\n'+
    'ASIR-01;PC;Activo;Ubuntu;16;IT-01;2019-01-02;2022-01-02\r\n'+
    'ASIR-02;PC;Activo;Ubuntu;8;IT-02;;\r\n'+
    'Portátil Ñ;Portátil;Activo;Windows 11;32;IT-03;;\r\n'+
    'PC-Red;PC;Activo;Linux;-8;IT-04;;\r\n'+
    'PC-Lab;PC;Activo;Linux;16;IT-05;;\r\n'+
    'PC-Lab;PC;Activo;Linux;16;IT-06;;';
  await page.setInputFiles('#bulk-file',{name:'equipos.csv',mimeType:'text/csv',buffer:Buffer.from('\uFEFF'+data)});
  await expect(page.locator('#bulk-status')).toContainText('3 altas propuestas');
  const get=async locator=>{
    const download=page.waitForEvent('download');
    await locator.click();
    return readFile(await (await download).path(),'utf8');
  };
  expect(parseCSV(await get(page.locator('#bulk a')))).toHaveLength(2);
  expect(parseCSV(await get(page.locator('#bulk-errors')))).toHaveLength(3);
  await evidence(page,'revision-csv','#bulk');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#bulk-confirm');
  await expect(page.locator('#bulk-status')).toContainText('3 equipos creados');
  await page.locator('.tabs a[href="#equipos"]').click();
  await expect(page.locator('#matches')).toHaveText('3 de 3');
  await page.fill('#search [name=identity]','ASIR');
  await page.locator('#reports summary').click();
  const report=JSON.parse(await get(page.locator('#summary-downloads button').first()));
  expect(report.total).toBe(2);
  expect(await get(page.locator('#summary-downloads button').last())).toContain('ASIR&#45;02');
  await evidence(page,'informes','#reports');
  await page.locator('#reports summary').click();
  await page.locator('#renewal summary').click();
  await page.getByText('Revisar equipos',{exact:true}).click();
  await expect(page.locator('#renewal-results')).toContainText('Garantía vencida');
  expect(parseCSV(await get(page.locator('#renewal-csv')))).toHaveLength(3);
  await evidence(page,'renovacion','#renewal');
  await page.locator('.tabs a[href="#avisos"]').click();
  await page.selectOption('#operations-filters [name=estado]','Caducado');
  expect(JSON.parse(await get(page.getByText('Descargar JSON',{exact:true}).filter({visible:true}))).total).toBe(1);
});

test('fase 7 · decodifica QR, imprime una y varias etiquetas y retorna tras el login',async({page})=>{
  const email=uniqueEmail('etiquetas');
  await registerAndLogin(page,email);
  await createAsset(page,'ASIR-01','192.0.2.61');
  await page.locator('.tabs a[href="#ficha"]').click();
  await page.fill('#asset-form [name=codigo_inventario]','INV-2026-002');
  const row=await createAsset(page,'ASIR-02','192.0.2.62');
  const id=await row.getAttribute('data-id');
  await row.locator('[data-action=detail]').click();
  const open=async selector=>{
    const tab=page.context().waitForEvent('page');
    await page.click(selector);
    const labels=await tab;
    await labels.waitForSelector('article img');
    return labels;
  };
  const single=await open('#profile a');
  await expect(single.locator('article')).toHaveCount(1);
  await expect(single.locator('article')).toContainText('INV-2026-002');
  const raster=await single.locator('img').evaluate(async image=>{
    await image.decode();
    const canvas=document.createElement('canvas');
    const size=canvas.width=canvas.height=image.naturalWidth;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0);
    return {size,bytes:Array.from(ctx.getImageData(0,0,size,size).data)};
  });
  const result=require('jsqr')(Uint8ClampedArray.from(raster.bytes),raster.size,raster.size);
  expect(new URL(result.data).pathname).toBe('/q/'+id);
  expect(result.data).not.toMatch(/192\.0|INV-|ASIR|\?|#/);
  await single.close();
  await page.keyboard.press('Escape');
  await page.getByLabel('Etiqueta QR de ASIR-01').check();
  await page.getByLabel('Etiqueta QR de ASIR-02').check();
  const sheet=await open('#labels');
  await expect(sheet.locator('article')).toHaveCount(2);
  await evidence(sheet,'etiquetas','header');
  await sheet.emulateMedia({media:'print'});
  await expect(sheet.locator('header')).toBeHidden();
  const pdf=await sheet.pdf({preferCSSPageSize:true});
  expect(pdf.subarray(0,4).toString()).toBe('%PDF');
  if(process.env.EVIDENCIAS_7) await require('node:fs/promises').writeFile(process.env.EVIDENCIAS_7+'/etiquetas-a4.pdf',pdf);
  await sheet.close();
  await page.context().clearCookies();
  await page.goto(result.data);
  await expect(page).toHaveURL(new RegExp('/login\\?equipo='+id+'$'));
  await page.fill('#email',email);
  await page.fill('#password',password);
  await page.click('button');
  await expect(page.locator('#history')).toContainText('ASIR-02');
});

test('fase 7 · presupuesto parcial, sustitución única y CSV exacto',async({page,baseURL})=>{
  await registerAndLogin(page,uniqueEmail('presupuesto'));
  for(const nombre of ['PC-01','PC-02']){
    const response=await page.request.post('/api/activos',{headers:{Origin:baseURL},data:{
      nombre,tipo:'PC',estado:'Activo',sistema_operativo:'Ubuntu',espacio:'Laboratorio ASIR',ram_gb:8,
      almacenamiento_total_gb:256,almacenamiento_tipo:'HDD',software:'VirtualBox | 7.10'}});
    const {id}=await response.json();
    expect((await page.request.post('/api/activos/'+id+'/verificar',{headers:{Origin:baseURL}})).status()).toBe(204);
  }
  await page.locator('.tabs a[href="#informe"]').click();
  await page.click('#comparison-demo');
  await page.fill('#comparison-form [name=puestos]','2');
  await page.selectOption('#comparison-form [name=tipo]','SSD NVMe');
  await page.click('#comparison-form button[type=submit]');
  await page.click('#budget summary');
  await page.fill('#budget [name=precio_ram]','25,15');
  const calculate=page.getByText('Calcular presupuesto',{exact:true});
  await calculate.click();
  await expect(page.locator('#budget-note')).toContainText('incompleto');
  await page.fill('#budget [name=disco]','70,20');
  await calculate.click();
  await expect(page.locator('#budget-note')).toContainText('190,70 €');
  await expect(page.locator('#budget-lines tbody tr')).toHaveCount(2);
  const download=page.waitForEvent('download');
  await page.click('#budget-csv');
  const rows=parseCSV(await readFile(await (await download).path(),'utf8'));
  expect(rows.map(r=>r['Subtotal estimado EUR'])).toEqual(['50,30','140,40','190,70']);
  await evidence(page,'presupuesto','#budget');
});

test('sincroniza permisos tras degradar una sesión abierta',async({page,browser,baseURL})=>{
  await registerAndLogin(page,uniqueEmail('roles'));
  const email=uniqueEmail('tecnico');
  const headers={Origin:baseURL};
  await page.request.post('/api/usuarios',{headers,data:{email,password,rol:'Tecnico'}});
  const members=await page.request.get('/api/usuarios').then(r=>r.json());
  const context=await browser.newContext();
  try {
    const tech=await context.newPage();
    await tech.goto(baseURL+'/login');
    await login(tech,email);
    await expect(tech.locator('[data-write]').first()).toBeVisible();
    const row=await createAsset(tech,'Borrador','192.0.2.77');
    await row.getByText('Editar').click();
    await tech.locator('#nombre').fill('Borrador conservado');
    if(process.env.EVIDENCIAS_7) await tech.screenshot({path:process.env.EVIDENCIAS_7+'/permisos-antes.png'});
    await page.request.patch('/api/usuarios/'+members.find(m=>m.email===email).id,{headers,data:{rol:'Lector'}});
    await tech.evaluate(()=>fetch('/api/lotes/plantilla'));
    await expect(tech.locator('#identity')).toContainText('Lector');
    await expect(tech.locator('[data-write]').first()).toBeHidden();
    await expect(tech.locator('#nombre')).toHaveValue('Borrador conservado');
    await expect(tech.locator('#submit-asset')).toBeDisabled();
    await expect(tech.locator('#role-notice')).toBeVisible();
    if(process.env.EVIDENCIAS_7) await tech.screenshot({path:process.env.EVIDENCIAS_7+'/permisos-despues.png'});
    const result=await tech.evaluate(async()=>{const r=await fetch('/api/lotes/plantilla');return r.status;});
    expect(result).toBe(403);
  } finally {await context.close();}
});

test('rechaza origen ajeno y limita intentos de acceso', async ({page,baseURL}) => {
  const post=(origin,ip='192.0.2.1')=>page.request.post('/login',{headers:{Origin:origin,'X-Forwarded-For':ip},form:{email:'nobody@example.test',password:'incorrecta'},maxRedirects:0});
  expect((await post('https://otro.example')).status()).toBe(403);
  for(let n=0;n<10;n++) expect((await post(baseURL,'192.0.2.'+(n+10))).status()).toBe(302);
  expect((await post(baseURL)).status()).toBe(429);
});
