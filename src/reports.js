const {todayMadrid,expiryStatus,fail,money}=require('./operations-values');
const {cents}=require('./operations-costs');
const {noticeMatches}=require('../public/operation-filters');
const {revision}=require('../public/preparacion');
const {roomName,missingFields}=require('../public/asset-filters');
const {sendCSV,decimal}=require('./csv');

function summary(assets) {
  return assets.map(a=>({
    Equipo:a.nombre,Código:a.codigo_inventario,Tipo:a.tipo,Estado:a.estado,
    Ubicación:roomName(a),Sistema:a.sistema_operativo,Entorno:a.entorno,
    Verificación:revision(a),'Campos pendientes':missingFields(a)
  }));
}
function notices(ops,query){
  return ops.avisos.filter(row=>noticeMatches(row,query)).map(row=>({
    Tipo:row.tipo,Elemento:row.nombre,Vencimiento:row.vencimiento,
    'Días restantes':row.dias,Estado:row.estado
  }));
}
// Keep every user-controlled cell on one line. Encode punctuation before Markdown parsing.
function safeCell(value){
  return String(value??'—').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ')
    .replace(/[^\p{L}\p{M}\p{N} ]/gu,c=>'&#'+c.codePointAt(0)+';');
}
function markdown(title,date,rows){
  const lines=['# '+title,'',date+' · '+rows.length+' registros',''];
  if(rows.length){
    const headers=Object.keys(rows[0]);
    const line=cells=>'| '+cells.join(' | ')+' |';
    lines.push(line(headers),line(headers.map(()=>'---')));
    for(const row of rows) lines.push(line(headers.map(k=>safeCell(row[k]))));
  }
  return lines.join('\n')+'\n';
}
function sendReport(res,kind,format,rows,date=todayMadrid()){
  const title=kind==='resumen'?'Resumen de inventario':'Caducidades';
  res.attachment(kind+'-'+date+'.'+format);
  if(format==='json') return res.json({informe:title,fecha:date,total:rows.length,registros:rows});
  res.type('text/markdown').send(markdown(title,date,rows));
}

function anniversary(date,years){
  const year=Number(date.slice(0,4))+years;
  const target=String(year).padStart(4,'0')+date.slice(4);
  return date.endsWith('-02-29') && new Date(target+'T00:00Z').getUTCMonth()===2 ? year+'-02-28' : target;
}
function renewal(ops,query) {
  function threshold(key,max) {
    const n=Number(query[key]);
    if(!Number.isInteger(n)||n<1||n>max) fail(400,'Revisa los umbrales de renovación.');
    return n;
  }
  const age=threshold('edad',100),life=threshold('ciclo',100),days=threshold('dias',3650),faults=threshold('averias',100);
  const limit=money(query.coste);
  const rows=[];
  for(const a of ops.activos.filter(a=>!a.archivado)){
    const reasons=[];
    let next=null;
    if(!a.fecha_compra) reasons.push('Revisar fecha de compra desconocida');
    else {
      if(anniversary(a.fecha_compra,age)<=ops.hoy) reasons.push('Antigüedad de al menos '+age+' años');
      next=anniversary(a.fecha_compra,life);
      const left=expiryStatus(next,false,ops.hoy).dias;
      if(left<=days) reasons.push(left<0?'Ciclo orientativo superado':'Fin de ciclo en '+left+' días');
    }
    const warranty=expiryStatus(a.fin_garantia,a.garantia_sin_caducidad,ops.hoy).estado;
    if(warranty==='Caducado') reasons.push('Garantía vencida');
    if(warranty==='Fecha desconocida') reasons.push('Revisar garantía desconocida');
    if(a.averias>=faults) reasons.push(a.averias+' averías no canceladas');
    if(limit!=null && a.mantenimiento_real!=null && cents(a.mantenimiento_real)>=cents(limit))
      reasons.push('Mantenimiento registrado ≥ '+limit+' €');
    if(a.reales_desconocidos) reasons.push('Revisar '+a.reales_desconocidos+' importes pendientes');
    if(reasons.length) rows.push([a.nombre,a.fecha_compra,next,a.mantenimiento_real,reasons.join(' · ')]);
  }
  return rows;
}
function sendRenewal(res,ops,query,csv){
  const rows=renewal(ops,query);
  const headers=['Equipo','Compra','Fin de ciclo orientativo','Mantenimiento real (EUR)','Motivos de revisión'];
  if(!csv) return res.json({headers,rows,fecha:ops.hoy});
  sendCSV(res,'renovacion',[headers,...rows.map(([name,date,next,cost,why])=>[name,date,next,decimal(cost),why])],ops.hoy);
}
module.exports={summary,notices,markdown,sendReport,renewal,sendRenewal};
