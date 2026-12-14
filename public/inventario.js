const assetForm = document.querySelector('#asset-form');
const assetRows = document.querySelector('#asset-rows');
const statusFilter = document.querySelector('#status-filter');
const formFeedback = document.querySelector('#form-feedback');
const listFeedback = document.querySelector('#list-feedback');
const submitButton = document.querySelector('#submit-asset');
const cancelEditButton = document.querySelector('#cancel-edit');
const exportButton = document.querySelector('#export-assets');
let editingAssetId = null;

function setFormMessage(message) {
  formFeedback.textContent = message;
}

function appendCell(row, value) {
  const cell = document.createElement('td');
  cell.textContent = value;
  row.append(cell);
}

function createActionButton(label, action, className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.dataset.action = action;
  button.className = `row-action ${className}`.trim();
  return button;
}

function renderAssets(assets) {
  assetRows.replaceChildren();

  if (!assets.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 6;
    cell.textContent = 'No hay equipos que mostrar.';
    row.append(cell);
    assetRows.append(row);
    return;
  }

  for (const asset of assets) {
    const row = document.createElement('tr');
    row.dataset.id = asset.id;
    appendCell(row, asset.nombre);
    appendCell(row, asset.tipo);
    appendCell(row, asset.direccion_ip);
    appendCell(row, asset.sistema_operativo);
    appendCell(row, asset.estado);

    const actions = document.createElement('td');
    actions.className = 'actions';
    actions.append(
      createActionButton('Editar', 'edit'),
      createActionButton('Eliminar', 'delete', 'delete-button'),
    );
    row.append(actions);
    assetRows.append(row);
  }
}

async function loadAssets() {
  listFeedback.textContent = '';

  try {
    const response = await fetch('/api/activos');
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudieron cargar los equipos.');
    renderAssets(filterAssets(result, statusFilter.value));
  } catch (error) {
    listFeedback.textContent = error.message;
    assetRows.replaceChildren();
  }
}

function resetAssetForm() {
  editingAssetId = null;
  assetForm.reset();
  submitButton.textContent = 'Añadir equipo';
  cancelEditButton.hidden = true;
  setFormMessage('');
}

assetForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setFormMessage('');

  const asset = Object.fromEntries(new FormData(assetForm));
  const isEditing = editingAssetId !== null;
  const url = isEditing ? `/api/activos/${editingAssetId}` : '/api/activos';

  try {
    const response = await fetch(url, {
      method: isEditing ? 'PUT' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(asset),
    });
    const result = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo guardar el equipo.');

    resetAssetForm();
    await loadAssets();
  } catch (error) {
    setFormMessage(error.message);
  }
});

assetRows.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const row = button.closest('tr');
  const assetId = row.dataset.id;

  if (button.dataset.action === 'edit') {
    const response = await fetch('/api/activos');
    if (!response.ok) {
      listFeedback.textContent = 'No se pudo cargar el equipo para editar.';
      return;
    }
    const assets = await response.json();
    const asset = assets.find((item) => String(item.id) === assetId);
    if (!asset) return;

    editingAssetId = asset.id;
    for (const [field, value] of Object.entries(asset)) {
      const input = assetForm.elements.namedItem(field);
      if (input) input.value = value;
    }
    submitButton.textContent = 'Guardar cambios';
    cancelEditButton.hidden = false;
    setFormMessage(`Editando ${asset.nombre}.`);
    assetForm.elements.namedItem('nombre').focus();
    return;
  }

  if (button.dataset.action === 'delete') {
    const name = row.cells[0].textContent;
    if (!window.confirm(`¿Eliminar el equipo «${name}»?`)) return;

    try {
      const response = await fetch(`/api/activos/${assetId}`, { method: 'DELETE' });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || 'No se pudo eliminar el equipo.');
      }
      if (String(editingAssetId) === assetId) resetAssetForm();
      await loadAssets();
    } catch (error) {
      listFeedback.textContent = error.message;
    }
  }
});

statusFilter.addEventListener('change', loadAssets);
cancelEditButton.addEventListener('click', resetAssetForm);
exportButton.addEventListener('click', async () => {
  listFeedback.textContent = '';

  try {
    const response = await fetch('/api/activos/exportar');
    if (
      !response.ok
      || response.redirected
      || !response.headers.get('content-type')?.startsWith('text/csv')
    ) {
      throw new Error('No se pudo descargar el inventario. Inicia sesión de nuevo si es necesario.');
    }

    const downloadUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = 'inventario.csv';
    link.click();
    URL.revokeObjectURL(downloadUrl);
  } catch (error) {
    listFeedback.textContent = error.message;
  }
});
loadAssets();