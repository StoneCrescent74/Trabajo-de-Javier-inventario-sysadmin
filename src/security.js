const permissions = Object.freeze({
  Administrador: ['consultar','exportar','editar','archivar','administrar'],
  Tecnico: ['consultar','exportar','editar'],
  Lector: ['consultar','exportar'],
});
const roles = Object.keys(permissions);
function can(role, permission) {
  return Object.hasOwn(permissions, role) && permissions[role].includes(permission);
}
function validSecret(secret) {
  return typeof secret === 'string' && secret.trim().length >= 32 &&
    !/^(replace-with-|playwright-test-|changeme|your[-_ ])/i.test(secret.trim());
}
module.exports = { roles, can, validSecret };
