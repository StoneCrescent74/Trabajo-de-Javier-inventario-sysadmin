const {money}=require('./operations-values');
const {cents,euros}=require('./operations-costs');
const {decimal}=require('./csv');

const categories=[
  ['ram','Ampliación de RAM',['RAM']],
  ['disco','Almacenamiento',['Almacenamiento','Tipo de almacenamiento']],
  ['espacio','Liberar espacio',['Liberar espacio']],
  ['software','Software (paquete)',['Instalación','Actualización']],
  ['virtualizacion','Configuración de virtualización',['Virtualización']],
];
function budget(room,prices){
  const devices=[...new Map(room.equipos.filter(a=>a.fisico && a.estado==='Activo').map(a=>[a.id,a])).values()];
  const pending=devices.filter(a=>a.pendientes.length).map(a=>a.nombre+' · '+a.pendientes.join(', '));
  if(!devices.length) pending.push('Sin equipos físicos activos en la ubicación.');
  let total=0n;
  const lines=[];
  for(const [key,label,changes] of categories){
    const price=money(prices?.[key]);
    const names=devices.filter(a=>changes.some(c=>a.intervenciones.includes(c)))
      .map(a=>a.nombre+' · '+(a.codigo||'#'+a.id));
    if(!names.length) continue;
    const subtotal=price==null?null:cents(price)*BigInt(names.length);
    if(subtotal!==null) total+=subtotal;
    lines.push({label,names,count:names.length,price:price==null?null:euros(cents(price)),subtotal:subtotal===null?null:euros(subtotal)});
  }
  const complete=!pending.length && !lines.some(l=>l.price===null);
  return {room:room.nombre,lines,pending,complete,total:complete?euros(total):null,
    known:complete||lines.some(l=>l.price!==null)?euros(total):null};
}
function budgetRows(b) {
  return [['Ubicación','Componente estimado','Cantidad','Unitario estimado EUR','Subtotal estimado EUR','Equipos o motivo'],
    ...b.lines.map(l=>[b.room,l.label,l.count,decimal(l.price),decimal(l.subtotal),l.names.join(' · ')]),
    ...b.pending.map(reason=>[b.room,'Revisar',null,null,null,reason]),
    [b.room,b.complete?'Total estimado':'Parcial conocido · presupuesto incompleto',null,null,decimal(b.known),
      'Equipos físicos activos. Verificar compatibilidad antes de comprar.']];
}
module.exports={budget,budgetRows};
