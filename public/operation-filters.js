function workMatches(row,f,assets) {
  const closed=['Resuelta','Cancelada'].includes(row.estado);
  return (!f.seguimiento || (f.seguimiento==='Cerradas')===closed) &&
    (!f.activo_id || String(row.activo_id)===f.activo_id) &&
    (!f.tecnico_id || String(row.tecnico_id)===f.tecnico_id) &&
    (!f.prioridad || row.prioridad===f.prioridad) &&
    (!f.desde || row.fecha>=f.desde) && (!f.hasta || row.fecha<=f.hasta) &&
    (!f.recurrentes || (row.clase==='Avería' && row.estado!=='Cancelada' &&
      assets.some(a=>a.id===row.activo_id && a.averias>=2)));
}
function noticeMatches(row,f) {
  return (!f.tipo || row.tipo===f.tipo) && (!f.estado || row.estado===f.estado);
}
function seatMatches(row,f) {
  return !f.plazas || (f.plazas==='disponibles' ? row.disponibles>0 : row.asignadas>0);
}
if (typeof module!=='undefined') module.exports={workMatches,noticeMatches,seatMatches};
