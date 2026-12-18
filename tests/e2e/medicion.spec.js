const {test,expect}=require('@playwright/test');
const {Client}=require('pg');
const {getDatabaseUrls}=require('../../src/test-db-init');
const {randomUUID}=require('crypto');
const fs=require('fs');
if(process.env.MEDICION_DIR) test('medición local y capturas',async({page,baseURL})=>{
  test.setTimeout(120000);
  const output=process.env.MEDICION_DIR;
  test.skip(!output,'Medición manual');
  const email='medicion-'+randomUUID()+'@example.test';
  const password='PruebasE2E-123!';
  await page.goto('/registro');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button',{name:'Registrarme'}).click();
  await page.waitForURL(/login/);
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button',{name:'Entrar'}).click();
  await page.waitForURL(/inventario/);
  const me=await page.request.get('/api/me').then(r=>r.json());
  const db=new Client(getDatabaseUrls().testUrl);
  await db.connect();
  const results=[];
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const measure=async(fn)=>{
    const times=[];
    for(let i=0;i<5;i++){const start=performance.now();await fn();times.push(performance.now()-start);}
    return Math.round(times.sort((a,b)=>a-b)[2]);
  };
  try {
    let previous=0;
    for(const n of [100,500,1000]){
      await db.query("INSERT INTO activos(organizacion_id,usuario_id,nombre,tipo,sistema_operativo,estado,ram_gb,espacio) SELECT $1,$2,'PC-'||i,'PC','Linux','Activo',16,'Aula '||((i-1)/20+1) FROM generate_series($3::int,$4::int) i",[me.organizacion_id,me.usuario_id,previous+1,n]);
      previous=n;
      await page.goto('/inventario?medicion='+randomUUID()+'#equipos');
      await expect(page.locator('#matches')).toHaveText(n+' de '+n);
      const record={activos:n};
      record.dashboard=await measure(async()=>{await page.goto('/inventario?medicion='+randomUUID()+'#panel');await expect(page.locator('#panel')).toBeVisible();await page.waitForFunction(()=>document.querySelector('#dashboard')?.textContent?.includes('Total'));});
      record.inventario=await measure(async()=>{await page.goto('/inventario?medicion='+randomUUID()+'#equipos');await expect(page.locator('#matches')).toHaveText(n+' de '+n);});
      record.busqueda=await measure(async()=>{await page.locator('#search [name=identity]').fill('PC-1');await page.locator('#search [name=identity]').fill('');});
      record.filtro=await measure(async()=>{await page.locator('#status-filter').selectOption('Baja');await page.locator('#status-filter').selectOption('Todos');});
      record.paginacion=await measure(async()=>{await page.locator('#equipos .pager button').last().click();await page.locator('#equipos .pager button').first().click();});
      record.comparador=await measure(async()=>{const r=await page.request.post('/api/comparacion',{headers:{Origin:baseURL},data:{puestos:20,dias:90,ram:16,total:512,libre:0,tipo:'',virtualizacion:'',programas:[]}});expect(r.ok()).toBeTruthy();await r.json();});
      record.informe=await measure(async()=>{const r=await page.request.get('/api/exportaciones/inventario');expect(r.ok()).toBeTruthy();await r.body();});
      results.push(record);
      fs.writeFileSync(output+'/rendimiento.json',JSON.stringify(results,null,2));
    }
    for(const [width,height] of [[1920,1080],[1366,768],[1280,720],[768,1024],[390,844],[360,800]]){
      await page.setViewportSize({width,height});
      for(const section of ['panel','equipos','ficha','ubicaciones','informe']){
        await page.goto('/inventario#'+section);
        await expect(page.locator('#'+section)).toBeVisible();
        await page.waitForTimeout(150);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({path:output+'/'+section+'-'+width+'.png'});
      }
    }
    expect(errors).toEqual([]);
  } finally {await db.end();}
});
