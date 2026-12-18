import { describe, expect, it } from 'vitest';
import validation from '../../src/asset-validation.js';

const { validateAsset } = validation;

const validAsset = {
  nombre: 'Servidor de pruebas',
  tipo: 'Servidor',
  direccion_ip: '192.168.1.20',
  sistema_operativo: 'Linux',
  estado: 'Activo',
};

describe('validación de equipos del servidor', () => {
  it('acepta una dirección IP válida', () => {
    expect(validateAsset(validAsset)).toEqual(validAsset);
  });

  it('rechaza una dirección IP incorrecta', () => {
    expect(validateAsset({ ...validAsset, direccion_ip: '999.168.1.20' })).toBeNull();
  });

  it('rechaza campos obligatorios vacíos', () => {
    expect(validateAsset({ ...validAsset, nombre: '   ' })).toBeNull();
  });

  it('rechaza un estado incorrecto', () => {
    expect(validateAsset({ ...validAsset, estado: 'Disponible' })).toBeNull();
  });
});
it('rechaza fichas incoherentes', () => {
  for (const data of [{ ram_gb: -2 }, { edificio: 32 }, { software: 'Sin versión' }]) {
    expect(validateAsset({ ...validAsset, ...data })).toBeNull();
  }
});

it('admite equipos sin IP y rechaza valores que no son texto', () => {
  expect(validateAsset({...validAsset, direccion_ip:''})).toBeTruthy();
  expect(validateAsset({...validAsset, direccion_ip:null})).toBeTruthy();
  expect(validateAsset({...validAsset, direccion_ip:123})).toBeNull();
});

import security from '../../src/security.js';
import management from '../../src/management-validation.js';

describe('permisos y configuración', () => {
  it('limita las acciones de cada rol', () => {
    expect(security.can('Administrador','administrar')).toBe(true);
    expect(security.can('Tecnico','editar')).toBe(true);
    expect(security.can('Tecnico','archivar')).toBe(false);
    expect(security.can('Lector','exportar')).toBe(true);
    expect(security.can('Lector','editar')).toBe(false);
    expect(security.can('desconocido','consultar')).toBe(false);
  });
  it('rechaza secretos débiles y marcadores', () => {
    expect(security.validSecret('corto')).toBe(false);
    expect(security.validSecret('replace-with-a-random-secret-before-running')).toBe(false);
    expect(security.validSecret('x'.repeat(32))).toBe(true);
  });
  it('valida fechas reales, orden y entorno', () => {
    expect(management.validDate('2025-02-29')).toBe(false);
    expect(management.validDate('2028-02-29')).toBe(true);
    expect(management.validateManagement({fecha_compra:'2026-03-01',fin_garantia:'2025-01-01'},{})).toBeNull();
    expect(management.validateManagement({entorno:'otro'},{})).toBeNull();
  });
});

it('rechaza bases remotas y parámetros de conexión en pruebas', () => {
  const { spawnSync } = require('node:child_process');
  for (const url of ['postgres://example.org/inventario','postgres://127.0.0.1/inventario?host=example.org']) {
    const result = spawnSync(process.execPath,['-e',"require('./src/test-db-init').getDatabaseUrls()"],
      {env:{...process.env,DATABASE_URL:url,TEST_DATABASE_URL:'',NODE_ENV:'test'}});
    expect(result.status).not.toBe(0);
  }
});

import classrooms from '../../src/classroom-comparison.js';
import csvReports from '../../src/csv.js';
import imports from '../../src/import-routes.js';
import exportsReport from '../../src/export-routes.js';
import Papa from 'papaparse';
const asir = {puestos:20,dias:90,ram:16,total:512,libre:0,tipo:'',virtualizacion:'',
  programas:[{nombre:'VirtualBox',minima:''}]};
const now = Date.parse('2026-12-17T10:00:00Z');
const equipment = (id, changes={}) => ({id,nombre:'PC '+id,puesto:id,tipo:'PC',estado:'Activo',
  verificado_en:new Date(now).toISOString(),ram_gb:16,almacenamiento_total_gb:512,
  software:'VirtualBox | 7.10',...changes});
const room = (id, count, changes={}) => ({id,nombre:'Aula '+id,filas:5,columnas:5,primer_puesto:1,
  equipos:Array.from({length:count},(_,i) => equipment(i+1)),...changes});

describe('comparación de aulas', () => {
  it('cubre el objetivo exacto y el excedente, limita el porcentaje y calcula el déficit', () => {
    const results = classrooms.compareClassrooms([room(3,10),room(1,20),room(2,22)],asir,now);
    expect(results.map(a => [a.id,a.disponibles,a.faltan,a.porcentaje])).toEqual([[2,22,0,100],[1,20,0,100],[3,10,10,50]]);
    expect(classrooms.compareClassrooms([room(3,10)],asir,now).every(a=>a.faltan > 0)).toBe(true);
  });
  it('excluye virtuales, archivados, inactivos y equipos sin puesto, y no duplica puestos', () => {
    const assets = [equipment(1),equipment(2,{puesto:1}),equipment(3,{tipo:'Máquina virtual'}),
      equipment(4,{archivado:true}),equipment(5,{estado:'Baja'}),equipment(6,{puesto:null})];
    const results = classrooms.compareClassrooms([room(1,0,{equipos:assets}),room(2,0,{filas:0,columnas:0,equipos:assets})],asir,now);
    expect(results[0].disponibles).toBe(1);
    expect(results[1].capacidad).toBeNull();
    expect(results[1].disponibles).toBeNull();
  });
  it('separa requisitos desconocidos, incompatible y capacidad total del espacio libre', () => {
    const settings = {...asir,libre:100,virtualizacion:'habilitada',tipo:'SSD NVMe'};
    const assets = [equipment(1,{ram_gb:null,virtualizacion:'desconocida',almacenamiento_libre_gb:null}),
      equipment(2,{verificado_en:'2025-01-01',almacenamiento_libre_gb:10,virtualizacion:'deshabilitada'})];
    const [result] = classrooms.compareClassrooms([room(1,0,{equipos:assets})],settings,now);
    expect(result.disponibles).toBe(0);
    expect(result.equipos[0].pendientes.join(' ')).toMatch(/RAM.*Espacio libre.*Virtualización desconocida/);
    expect(result.equipos[1].pendientes).toContain('Verificación ausente, caducada o inválida');
    expect(result.equipos[1].motivos).toContain('Virtualización deshabilitada');
    expect(result.liberar).toBe(1);
    expect(result.almacenamiento).toBe(0);
  });
  it('compara versiones por componentes y marca versiones opacas como pendientes', () => {
    expect(classrooms.compareVersions('7.9','7.10')).toBe(-1);
    expect(classrooms.compareVersions('7.10','7.9')).toBe(1);
    expect(classrooms.compareVersions('7.10','7.10.0')).toBe(0);
    expect(classrooms.compareVersions('7.10-beta','7.9')).toBeNull();
    const settings = {...asir,programas:[{nombre:'VirtualBox',minima:'7.10'},{nombre:'Firefox',minima:''}]};
    const assets = [equipment(1,{software:'VirtualBox | 7.10\nFirefox | ESR'}),
      equipment(2,{software:'VirtualBox | 7.10-beta\nFirefox | ESR'}),
      equipment(3,{software:'VirtualBox | 7.9'})];
    const [result] = classrooms.compareClassrooms([room(1,0,{equipos:assets})],settings,now);
    expect(result.disponibles).toBe(1);
    expect(result.equipos[1].pendientes[0]).toContain('Versión no comparable');
    expect(result.software).toBe(1);
    expect(result.actualizar).toBe(1);
  });
  it('prioriza el aula que cumple con menos equipos por intervenir y protege el CSV', () => {
    const withChanges = room(1,21);
    withChanges.equipos[20] = equipment(21,{ram_gb:8});
    const exact = room(2,20,{nombre:'=aula'});
    const sorted = classrooms.compareClassrooms([withChanges,exact],asir,now);
    expect(sorted[0].id).toBe(2);
    const csv = csvReports.reportCSV(classrooms.comparisonRows(asir,sorted,new Date(now).toISOString()));
    expect(csv).toContain("'=aula");
    expect(csv).toContain('RAM insuficiente');
    expect(csv).toContain('VirtualBox');
  });
});

import operationsValues from '../../src/operations-values.js';
import operationsCosts from '../../src/operations-costs.js';

describe('vencimientos y costes de operaciones', () => {
  it('clasifica cada límite como día natural en Madrid', () => {
    const {todayMadrid,expiryStatus}=operationsValues;
    expect(todayMadrid(new Date('2026-03-28T23:30:00Z'))).toBe('2026-03-29');
    const today='2026-03-29';
    const cases=[[-1,'Caducado'],[0,'Crítico'],[14,'Crítico'],[15,'Próximo'],[30,'Próximo'],
      [31,'Preventivo'],[90,'Preventivo'],[91,'Vigente']];
    for (const [days,state] of cases) {
      const due=new Date(Date.parse(today)+days*86400000).toISOString().slice(0,10);
      expect(expiryStatus(due,false,today)).toEqual({estado:state,dias:days});
    }
    expect(expiryStatus(null,false,today).estado).toBe('Fecha desconocida');
    expect(expiryStatus(null,true,today).estado).toBe('Sin caducidad');
  });
  it('distingue cero, importe desconocido y mensual/anual sin usar flotantes', () => {
    const {money}=operationsValues;
    const {licenseCosts}=operationsCosts;
    expect(money('0')).toBe('0');
    expect(money('')).toBeNull();
    expect(()=>money('0.009')).toThrow();
    const monthly=licenseCosts({coste_estimado:'0',coste_real:'12.34',periodicidad:'Mensual',equipos:[]});
    expect(monthly.estimado_anual).toBe('0.00');
    expect(monthly.real_anual).toBe('148.08');
    const perpetual=licenseCosts({coste_estimado:'25.00',coste_real:null,periodicidad:'Único',equipos:[]});
    expect(perpetual.estimado_unico).toBe('25.00');
    expect(perpetual.real_unico).toBeNull();
    expect(perpetual.real_anual).toBe('0.00');
  });
  it('distribuye los céntimos una sola vez y concilia los totales compartidos', () => {
    const {licenseCosts,summarizeCosts}=operationsCosts;
    const license={periodicidad:'Anual',coste_estimado:null,coste_real:'10.00',
      equipos:[{ubicacion_id:1,ubicacion:'A'},{ubicacion_id:2,ubicacion:'B'},{ubicacion_id:2,ubicacion:'B'}]};
    const costes=licenseCosts(license);
    expect(costes.real_mensual).toBe('0.83');
    expect(costes.real_anual).toBe('10.00');
    expect(costes.distribucion.map(d=>[d.real_mensual,d.real_anual])).toEqual([['0.28','3.33'],['0.55','6.67']]);
    expect(summarizeCosts([{...license,costes}]).real_anual).toEqual({importe:'10.00',desconocidos:0});
    expect(summarizeCosts([{...license,costes}]).estimado_anual).toEqual({importe:null,desconocidos:1});
  });
});

describe('importación técnica y formato de informes', () => {
  const linux={nombre:'Equipo ñ',tipo:'PC',serie:'To Be Filled By O.E.M.',ram_gb:8,sistema_operativo:'Linux',
    almacenamiento:'256G',direccion_ip:''};
  it('admite ficheros de los recolectores y no usa marcadores como identidad', () => {
    expect(imports.readImport(Buffer.from(JSON.stringify(linux)))).toMatchObject({serie:null,ram_gb:8,direccion_ip:null});
    expect(imports.readImport(Buffer.from('\uFEFF'+JSON.stringify({...linux,sistema_operativo:'Windows 11',
      serie:'HW-2026-X',almacenamiento_total_gb:512})))).toMatchObject({serie:'HW-2026-X',almacenamiento_total_gb:512});
    expect(imports.matchAssets([{id:1,serie:'default string'}],linux)).toEqual([]);
  });
  it('rechaza JSON malformado, incompleto, tipos inválidos y campos protegidos', () => {
    for (const raw of ['{','[]','{"nombre":"PC"}',JSON.stringify({...linux,ram_gb:'8'}),
      JSON.stringify({...linux,organizacion_id:1}),JSON.stringify({...linux,rol:'Administrador'})])
      expect(()=>imports.readImport(Buffer.from(raw))).toThrow();
    expect(()=>imports.readImport(Buffer.alloc(100001,32))).toThrow(/100 KB/);
  });
  it('encuentra coincidencias ambiguas y conserva los valores desconocidos', () => {
    const rows=[{id:1,serie:'HW-1',ram_gb:8},{id:2,serie:'HW-2',codigo_inventario:'PC-2'}];
    expect(imports.matchAssets(rows,{serie:'hw1',codigo_inventario:'pc-2'}).map(a=>a.id)).toEqual([1,2]);
    expect(imports.differences(rows[0],{ram_gb:16}).find(a=>a.campo==='ram_gb').estado).toBe('Modificado');
    expect(imports.differences(rows[0],{ram_gb:null}).find(a=>a.campo==='ram_gb').estado).toBe('Desconocido');
  });
  it('escapa texto con controles y conserva decimales, valores negativos y vacíos', () => {
    const text='Málaga; «año»\nPC "A"';
    const rows=[['Texto','Días','Importe','Fórmula','Con control','Dato'],[text,-1,csvReports.decimal('12.30'),
      '  =SUMA(A1)','\u0001\t+1',null]];
    const csv=csvReports.reportCSV(rows);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(Papa.parse(csv,{delimiter:';',skipEmptyLines:true}).data[1]).toEqual([text,'-1','12,30',"'  =SUMA(A1)","'\u0001\t+1",'']);
  });
  it('exporta todos los resultados filtrados y conserva la cabecera de un listado vacío', () => {
    const rows=Array.from({length:140},(_,i)=>({id:i+1,nombre:'PC '+i,espacio:i<125?'Aula Ñ':'Aula B',estado:'Activo'}));
    expect(exportsReport.inventoryRows('filtrados',rows,{location:'Aula Ñ'})).toHaveLength(126);
    expect(exportsReport.inventoryRows('filtrados',rows,{location:'No existe'})).toEqual([
      exportsReport.inventoryRows('inventario',rows,{})[0]]);
  });
});

import panel from '../../src/dashboard.js';
it('agrega verificaciones vencidas, plazas limitadas y prioridades abiertas',()=>{
  const data=panel.summarize([{estado:'Activo',verificado_en:'2001-01-01'}, {estado:'Baja'}],{
    licencias:[{disponibles:null,asignadas:2},{disponibles:3,asignadas:1}],
    intervenciones:[{estado:'Resuelta',prioridad:'Alta'},{estado:'En espera',prioridad:'Urgente'}],
    avisos:[{tipo:'Licencia',estado:'Crítico'}]});
  expect(data).toMatchObject({total:2,active:1,pending:2,expired:1,open:1,urgent:1,high:0,
    assigned:3,available:3,notices:{Licencia:{'Crítico':1}}});
});

import bulk from '../../src/bulk-csv.js';
import estimates from '../../src/budget.js';
import labels from '../../src/labels.js';
import reports from '../../src/reports.js';
describe('altas masivas y etiquetas',()=>{
  const header='Equipo,Tipo de equipo,Sistema operativo,Estado operativo';
  it('admite BOM, comillas, tildes y separadores habituales',()=>{
    for(const separator of [',',';','\t']){
      const record=['"Peña, ""A"""','PC','Ubuntu','Activo'].join(separator);
      const data=bulk.parseFile(Buffer.from('\uFEFF'+header.replaceAll(',',separator)+'\r\n'+record+'\r\n'));
      expect(data[0].raw.nombre).toBe('Peña, "A"');
    }
  });
  it('rechaza encabezados no autorizados, comillas rotas, binarios y exceso de filas',()=>{
    for(const file of [header+',usuario_id\nx',header+',nombre\nx',header+'\n"roto',header+'\n'+'a,b,c,d\n'.repeat(501),Buffer.from([255,254])])
      expect(()=>bulk.parseFile(Buffer.from(file))).toThrow();
  });
  it('identifica duplicados de varias filas y coincidencias con dos equipos',()=>{
    const file=header+',serie\nA,PC,Linux,Activo,X\na,PC,Linux,Activo,Y\nB,PC,Linux,Activo,SN-32';
    const {report}=bulk.review(bulk.parseFile(Buffer.from(file)),[{id:1,nombre:'B'},{id:2,nombre:'C',serie:'sn32'}],a=>a);
    expect(report.map(r=>r.estado)).toEqual(['Duplicada','Duplicada','Ambigua']);
  });
  it('rechaza bases QR locales, direcciones IP y credenciales en producción',()=>{
    for(const base of ['http://localhost:3000','https://127.0.0.1','https://192.168.10.2','https://u:p@example.org','https://[::1]','https://localhost.'])
      expect(()=>labels.labelOrigin(base,true)).toThrow();
    expect(labels.labelOrigin('https://centro.example/',true)).toBe('https://centro.example');
  });
});
describe('estimación y revisión de activos',()=>{
  const asset={id:1,nombre:'Servidor',fisico:true,estado:'Activo',pendientes:[],
    intervenciones:['RAM','Almacenamiento','Tipo de almacenamiento','Instalación','Actualización']};
  const room={nombre:'Aula',equipos:[asset,asset,{...asset,id:2},{...asset,id:3,fisico:false}]};
  it('cuenta una sola sustitución por disco y equipo con céntimos exactos',()=>{
    const b=estimates.budget(room,{ram:'0,10',disco:'40.25',software:'0'});
    expect(b.lines.map(l=>[l.count,l.subtotal])).toEqual([[2,'0.20'],[2,'80.50'],[2,'0.00']]);
    expect(b.total).toBe('80.70');
    expect(b.complete).toBe(true);
  });
  it('distingue precios pendientes, hardware desconocido y coste cero',()=>{
    expect(estimates.budget(room,{ram:'0'})).toMatchObject({total:null,known:'0.00',complete:false});
    expect(estimates.budget(room,{}).known).toBeNull();
    expect(estimates.budget({equipos:[{...asset,intervenciones:[],pendientes:['Falta RAM']}]},{}).total).toBeNull();
    expect(()=>estimates.budget(room,{ram:'-1'})).toThrow();
  });
  it('aplica antigüedad, vencimiento, averías, coste, ciclo y fechas desconocidas',()=>{
    const a={nombre:'PC',fecha_compra:'2020-02-29',fin_garantia:'2025-01-01',averias:2,mantenimiento_real:'49.90'};
    const rows=reports.renewal({hoy:'2026-02-01',activos:[a,{...a,archivado:true},{nombre:'Otro'}]},
      {edad:5,ciclo:6,averias:2,dias:30,coste:'49,90'});
    expect(rows).toHaveLength(2);
    expect(rows[0][2]).toBe('2026-02-28');
    for(const reason of ['Antigüedad','Garantía vencida','2 averías','49.90','27 días']) expect(rows[0][4]).toContain(reason);
    expect(rows[1][4]).toContain('desconocida');
  });
  it('no permite enlaces, HTML ni líneas de tabla inyectadas en Markdown',()=>{
    const report=reports.markdown('Resumen','2026-01-01',[{Equipo:'[x](https://a) | <img>\n# Título'}]);
    expect(report).not.toMatch(/https:|<img>|\[x\]|\n# Título/);
    expect(report).toContain('&#124;');
  });
});

it('solo confía en proxies configurados con IP y prefijos válidos',()=>{
  expect(security.trustedProxyNetworks('')).toBe(false);
  expect(security.trustedProxyNetworks('192.0.2.10,2001:db8::/64')).toEqual(['192.0.2.10','2001:db8::/64']);
  for(const value of ['true','1','0.0.0.0/0','::/0','192.0.2.1/33','10.0.0.1/','10.0.0.1,'])
    expect(()=>security.trustedProxyNetworks(value)).toThrow();
});
