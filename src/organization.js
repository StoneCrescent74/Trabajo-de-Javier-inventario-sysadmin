const { can } = require('./security');

// Serialize writes within an organization, including changes to membership.
async function withOrganization(pool, userId, permission, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'SELECT o.id FROM organizaciones o JOIN miembros m ON m.organizacion_id=o.id WHERE m.usuario_id=$1 FOR UPDATE OF o',
      [userId]);
    const membership = await client.query(
      'SELECT organizacion_id AS id, rol FROM miembros WHERE usuario_id=$1', [userId]);
    const member = membership.rows[0];
    if (!member || !can(member.rol, permission)) {
      const error = new Error('Permiso insuficiente.'); error.status = 403; throw error;
    }
    await client.query("SELECT set_config('app.actor_id', $1, true)", [String(userId)]);
    const result = await work(client, member.id);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

async function createOrganization(client, userId, name) {
  const org = await client.query('INSERT INTO organizaciones(nombre) VALUES ($1) RETURNING id', [name]);
  await client.query('INSERT INTO miembros(organizacion_id,usuario_id,rol) VALUES ($1,$2,$3)',
    [org.rows[0].id, userId, 'Administrador']);
}
module.exports = { withOrganization, createOrganization };
