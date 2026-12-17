const orgForm = document.querySelector('#org-form');
const memberForm = document.querySelector('#member-form');
const adminFeedback = document.querySelector('#admin-feedback');
async function adminRequest(url, method = 'GET', body) {
  const response = await fetch(url, { method, headers: body ? {'content-type':'application/json'} : {},
    body: body ? JSON.stringify(body) : undefined });
  if (response.redirected) throw new Error('Inicia sesión de nuevo.');
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'No se pudo completar la operación.');
  }
  return response.headers.get('content-type')?.includes('application/json') ? response.json() : null;
}
async function loadMembers() {
  const user = await userReady;
  if (user.rol !== 'Administrador') return;
  orgForm.elements.nombre.value = user.nombre;
  const members = await adminRequest('/api/usuarios');
  const box = document.querySelector('#members');
  box.replaceChildren();
  for (const member of members) {
    const line = document.createElement('p');
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Rol de ' + member.email);
    for (const role of ['Lector','Tecnico','Administrador']) select.add(new Option(role, role));
    select.value = member.rol;
    select.onchange = async () => {
      try {
        await adminRequest('/api/usuarios/' + member.id, 'PATCH', {rol:select.value});
        if (member.rol === 'Administrador' && member.id && select.value !== member.rol) location.reload();
        else await loadMembers();
      } catch (error) { select.value = member.rol; adminFeedback.textContent = error.message; }
    };
    line.append(member.email + ' · ', select);
    box.append(line);
  }
}
orgForm.onsubmit = async event => {
  event.preventDefault();
  try {
    await adminRequest('/api/organizacion','PATCH',Object.fromEntries(new FormData(orgForm)));
    adminFeedback.textContent = 'Organización actualizada.';
    location.reload();
  } catch (error) { adminFeedback.textContent = error.message; }
};
memberForm.onsubmit = async event => {
  event.preventDefault();
  try {
    await adminRequest('/api/usuarios','POST',Object.fromEntries(new FormData(memberForm)));
    memberForm.reset();
    adminFeedback.textContent = 'Usuario creado.';
    await loadMembers();
  } catch (error) { adminFeedback.textContent = error.message; }
};
let auditOffset = 0;
async function loadAudit(reset) {
  try {
    if (reset) auditOffset = 0;
    const events = await adminRequest('/api/auditoria?offset=' + auditOffset);
    const result = document.querySelector('#audit-result');
    const lines = events.map(e => new Date(e.fecha).toLocaleString('es-ES') + ' · ' +
      (e.activo_id ? 'Equipo #' + e.activo_id : e.detalle) + ' · ' + e.accion + ' · ' + (e.email || 'Autor desconocido'));
    result.textContent = (reset ? '' : result.textContent + '\n') + (lines.join('\n') || 'Sin eventos.');
    auditOffset += events.length;
    document.querySelector('#audit-more').hidden = events.length < 200;
  } catch (error) { adminFeedback.textContent = error.message; }
}
document.querySelector('#audit-load').onclick = () => loadAudit(true);
document.querySelector('#audit-more').onclick = () => loadAudit(false);
document.querySelector('.tabs a[href="#administracion"]').addEventListener('click', () => {
  loadMembers().catch(error => { adminFeedback.textContent = error.message; });
});
userReady.then(() => {
  showSection(location.hash.slice(1), false);
  if (location.hash === '#administracion') return loadMembers();
}).catch(() => {});
