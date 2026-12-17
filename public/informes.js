function addFormats(box,report,filters,feedback){
  for(const [format,type,label] of [['json','application/json','JSON'],['md','text/markdown','Markdown']]){
    box.append(opsButton('Descargar '+label,async()=>{
      try { await downloadFile('/api/exportaciones/'+report+'.'+format+'?'+new URLSearchParams(filters()),type); }
      catch(error){feedback.textContent=error.message;}
    }));
  }
}
addFormats(byId('summary-downloads'),'resumen',()=>({...inventoryFilters(),estado:statusFilter.value,revision:byId('revision').value}),listFeedback);

{
  const form=byId('renewal-form'),note=byId('renewal-note'),box=byId('renewal-results'),csv=byId('renewal-csv');
  let sequence=0;
  const query=()=>new URLSearchParams(new FormData(form));
  form.oninput=()=>{
    sequence++;
    csv.hidden=true;
    note.textContent='';
    box.replaceChildren();
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    form.oninput();
    const current=sequence;
    note.textContent='Revisando equipos…';
    try {
      const result=await adminRequest('/api/renovacion?'+query());
      if(sequence!==current) return;
      note.textContent='Referencia · '+result.fecha+' (Madrid). Sin importe registrado se muestra un guion.';
      box.append(opsTable(result.headers,result.rows));
      csv.hidden=false;
    } catch(error){if(sequence===current) note.textContent=error.message;}
  };
  csv.onclick=()=>downloadCSV('/api/renovacion/csv?'+query()).catch(e=>note.textContent=e.message);
}
