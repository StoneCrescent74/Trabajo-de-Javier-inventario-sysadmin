const QRCode=require('qrcode');
const {isIP}=require('node:net');
const {fail}=require('./operations-values');

function labelOrigin(base,production){
  let url;
  try {url=new URL(base);} catch {fail(400,'Configura QR_BASE_URL con el origen del inventario.');}
  const host=url.hostname.replace(/\.$/,'');
  const local=!production && host==='localhost';
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||
    (!local && (url.protocol!=='https:' || !host.includes('.') || host.endsWith('.localhost') || isIP(host) || host.startsWith('['))) ||
    !['http:','https:'].includes(url.protocol)) fail(400,'Usa un dominio HTTPS público para las etiquetas QR.');
  return url.origin;
}
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function installLabels(app,pool,permission,config){
  app.get('/q/:id',(req,res,next)=>{
    if(!/^[1-9]\d{0,9}$/.test(req.params.id)||Number(req.params.id)>2147483647) return res.sendStatus(404);
    if(!req.session.userId) return res.redirect('/login?equipo='+req.params.id);
    next();
  },...permission('consultar'),async(req,res)=>{
    const result=await pool.query('SELECT id FROM activos WHERE organizacion_id=$1 AND id=$2 AND NOT archivado',
      [req.member.organizacion_id,req.params.id]);
    if(!result.rowCount) return res.status(404).send('Equipo no disponible para esta cuenta.');
    res.redirect('/inventario#equipos?id='+req.params.id);
  });
  app.get('/etiquetas',...permission('exportar'),async(req,res)=>{
    const production=config.NODE_ENV==='production';
    const origin=labelOrigin(process.env.QR_BASE_URL || (production?process.env.RENDER_EXTERNAL_URL:'http://localhost:'+config.PORT),production);
    const ids=String(req.query.ids||'').split(',');
    if(ids.length>50 || ids.some(id=>!(/^[1-9]\d{0,9}$/).test(id)||Number(id)>2147483647)) fail(400,'Selecciona entre 1 y 50 equipos.');
    const {rows}=await pool.query(`SELECT id,nombre,codigo_inventario FROM activos
      WHERE organizacion_id=$1 AND NOT archivado AND id=ANY($2::int[]) ORDER BY nombre,id`,[req.member.organizacion_id,ids]);
    if(rows.length!==new Set(ids).size) fail(404,'Algún equipo no está disponible.');
    const labels=[];
    for(const a of rows){
      const png=await QRCode.toDataURL(origin+'/q/'+a.id,{errorCorrectionLevel:'M',scale:8,margin:4});
      labels.push('<article><img alt="QR de la ficha" src="'+png+'"><div><strong>'+escape(a.nombre)+'</strong><br>'+
        escape(a.codigo_inventario||'Sin código · #'+a.id)+'</div></article>');
    }
    res.send('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
      '<title>Etiquetas A4</title><link rel="stylesheet" href="/styles.css"><script defer src="/print.js"></script>'+
      '<body class="labels"><header><button>Imprimir etiquetas A4</button> '+(origin.startsWith('http://localhost:')?'Prueba local · válido solo en este equipo.':'')+
      '</header><main>'+labels.join('')+'</main></body></html>');
  });
}
module.exports={installLabels,labelOrigin};
