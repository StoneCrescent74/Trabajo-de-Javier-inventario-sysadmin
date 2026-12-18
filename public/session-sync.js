// Consult the current membership once for concurrent denied requests.
const originalFetch=window.fetch.bind(window);
let checkingPermissions=null;
window.fetch=async (input,options)=>{
  const response=await originalFetch(input,options);
  const url=new URL(typeof input==='string'?input:input.url||input,location.href);
  if(url.origin!==location.origin || !url.pathname.startsWith('/api/')) return response;
  if(response.status===401){
    location.assign('/login');
  } else if(response.status===403 && url.pathname!=='/api/me' && typeof currentUser!=='undefined' && currentUser){
    if(!checkingPermissions){
      checkingPermissions=originalFetch('/api/me',{cache:'no-store'}).then(async result=>{
        if(result.status===401) location.assign('/login');
        else if(result.ok){
          const member=await result.json();
          if(member.rol!==currentUser.rol || member.organizacion_id!==currentUser.organizacion_id) location.reload();
        }
      }).catch(()=>{}).finally(()=>{checkingPermissions=null;});
    }
    await checkingPermissions;
  }
  return response;
};
