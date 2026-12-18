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
function trustedProxyNetworks(value) {
  if(!value) return false;
  const {isIP}=require('node:net');
  const networks=value.split(',').map(part=>part.trim());
  for(const network of networks){
    const [address,prefix,...extra]=network.split('/');
    const family=isIP(address);
    if(!family || extra.length || (prefix!==undefined &&
      (!/^\d+$/.test(prefix)||Number(prefix)<1||Number(prefix)>(family===4?32:128)))){
      throw new Error('TRUSTED_PROXY_CIDRS inválido.');
    }
  }
  return networks;
}
module.exports = { roles, can, validSecret, trustedProxyNetworks };
