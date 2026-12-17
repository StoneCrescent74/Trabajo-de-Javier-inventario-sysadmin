{
  const file=byId('bulk-file'), status=byId('bulk-status'), preview=byId('bulk-preview');
  const confirmButton=byId('bulk-confirm'),errors=byId('bulk-errors');
  const base='/api/lotes/';
  let review;
  const options=extra=>({method:'POST',headers:{'Content-Type':'text/csv',...extra},body:file.files[0]});
  async function send(action,headers){
    file.disabled=true;
    try {
      const response=await fetch(base+action,options(headers));
      const data=await response.json();
      if(!response.ok) throw new Error(data.error);
      return data;
    } catch(error) {
      status.textContent=error instanceof SyntaxError || error instanceof TypeError ?
        'No se pudo procesar el archivo. Comprueba la sesión y la conexión.' : error.message;
    } finally {file.disabled=false;}
  }
  file.onchange=async()=>{
    preview.replaceChildren();
    confirmButton.hidden=errors.hidden=true;
    status.textContent='';
    if(!file.files.length) return;
    if(file.files[0].size>500000){status.textContent='El CSV supera 500 KB.';return;}
    status.textContent='Revisando el archivo…';
    review=await send('revisar');
    if(!review) return;
    const {filas,validas}=review;
    status.textContent=filas.length+' filas · '+validas+' altas propuestas · '+(filas.length-validas)+' omitidas. Revisión válida durante 15 minutos.';
    confirmButton.hidden=!validas;
    errors.hidden=filas.length===validas;
    preview.append(opsTable(['Fila','Equipo','Resultado','Motivo','Acción'],filas.map(r=>[r.fila,r.nombre,r.estado,r.motivo||'—',r.accion])));
  };
  errors.onclick=()=>downloadCSV(base+'errores',options()).catch(e=>status.textContent=e.message);
  confirmButton.onclick=async()=>{
    if(file.disabled || !confirm('¿Crear '+review.validas+' equipos y omitir '+(review.filas.length-review.validas)+' filas?')) return;
    confirmButton.hidden=true;
    const result=await send('confirmar',{'X-Revision':review.token,'X-Confirmar':'si'});
    if(!result) {status.append(' Vuelve a seleccionar el archivo.');file.value='';errors.hidden=true;return;}
    status.textContent=result.creados+' equipos creados · '+result.omitidos+' filas omitidas.';
    preview.replaceChildren();
    errors.hidden=true;
    file.value='';
    await loadAssets();
  };
}
