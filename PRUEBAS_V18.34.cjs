const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const src=f=>fs.readFileSync(path.join(__dirname,f),'utf8'),html=src('gestion-v2.html'),bridge=src('bridge.js'),worker=src('process-worker.js');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);};
const plain=x=>JSON.parse(JSON.stringify(x));
const legacy=[['Número de Guía','Colonia de destino','Tiempo del escaneo más reciente'],['A','HUARAZ','2026-12-21 12:00:00']];
const modern=[['Número de Guía',' Municipio DE Destino ','Tiempo del escaneo más reciente'],['B','CARAZ','2026-12-22 12:00:00']];
const mixed=[['Número de Guía','Municipio de Destino','Colonia de destino','Otra columna'],['C','HUANCAYO','TARMA','OK'],['D','','TARMA','OK']];
for(const source of [html,bridge]){
 const ctx=vm.createContext({});vm.runInContext(cut(source,'function normalizarMunicipioExportacionV1834(',source===html?'async function consolidarExportacionesGuias(':'function v16FusionExportacionIncremental('),ctx);
 assert.deepEqual(plain(ctx.normalizarMunicipioExportacionV1834(legacy)),legacy);
 assert.equal(ctx.normalizarMunicipioExportacionV1834(modern)[0][1],'Colonia de destino');
 const result=plain(ctx.normalizarMunicipioExportacionV1834(mixed));assert.deepEqual(result,[['Número de Guía','Colonia de destino','Otra columna'],['C','HUANCAYO','OK'],['D','TARMA','OK']]);
 if(source===bridge){
  vm.runInContext(cut(bridge,'function v16FusionExportacionIncremental(','var Mc='),ctx);
  let union=ctx.v16FusionExportacionIncremental(legacy,modern);assert.equal(union.total,2);assert.equal(union.filas[0].filter(x=>/colonia|municipio/i.test(x)).length,1);assert.equal(union.filas[2][1],'CARAZ');
  union=ctx.v16FusionExportacionIncremental(modern,legacy);assert.equal(union.total,2);assert.equal(union.filas[2][1],'HUARAZ');
  const actualizacion=[modern[0],['A','CHIMBOTE','2026-12-23 12:00:00']];union=ctx.v16FusionExportacionIncremental(legacy,actualizacion,true);assert.equal(union.actualizadas,1);assert.equal(union.filas[1][1],'CHIMBOTE');
  const parcial=[modern[0],['A','','2026-12-23 12:00:00']];union=ctx.v16FusionExportacionIncremental(legacy,parcial,true);assert.equal(union.filas[1][1],'HUARAZ');
 }
}
let out;const wc=vm.createContext({self:{postMessage:r=>out=r}});vm.runInContext(worker,wc);
const base=['Número de Guía','Tiempo de entrada','Tiempo del escaneo más reciente','Punto de escaneo más reciente','Punto de entrega','Identificación de transferencia y devolución','Estatus de firma','Provincia de destino','Ciudad de Destino','Empleado de entrega'];
const fecha=n=>new Date(Date.now()-n*3600000-5*3600000).toISOString().slice(0,19).replace('T',' ');
const fila=(g,...rest)=>[g,fecha(200),fecha(1),'ANC-05.pdv','ANC-05.pdv','NO DEVUELTO','NO FIRMADO','ANCASH','HUARAZ','EMP',...rest];
const catalog=[['NOMBRE SIMPLE','NOMBRE.SIMPLE2','Área 区域1','Región','ENCARGADO'],['ANC-05','ANC-05.pdv','ANCASH','R4','ENC']];
const track=[['Número de Guía','Último punto de operación','Tipo de operación más reciente','Duración del tiempo de espera','Último tiempo de funcionamiento','Punto de entrega'],['A','ANC-05.pdv','En ruta',120,fecha(120),'ANC-05.pdv']];
for(const [h,rows,esperados] of [
 [[...base,'Municipio de Destino'],[fila('A','INDEPENDENCIA')],['INDEPENDENCIA']],
 [[...base,'Colonia de destino'],[fila('A','HUARAZ')],['HUARAZ']],
 [[...base,'Municipio de Destino','Colonia de destino'],[fila('A','TARMA','HUARAZ'),fila('B','','CARAZ')],['TARMA','CARAZ']]
]){
 wc.self.onmessage({data:{sources:{'PDV LISTA':catalog,'EXPORTACION GUIAS':[h,...rows],'TRACK BREAK':track}}});assert(!out.error,out.error);
 assert.deepEqual(plain(out.records.map(x=>x.dsto)),esperados);
}
const state={value:''},info={textContent:''},token='demo',guia={guia:'A'},calls=[],ctx=vm.createContext({document:{getElementById:id=>id==='fDescargaDias'?state:info},guias:[guia],token,sesion:{rol:'ENCARGADO'},window:{V16DescargaPdvApi:{buscar:async xs=>{calls.push(xs);return [{guia:'A',descarga_pdv:'2026-12-15T01:00:00'}]}}},errorTexto:e=>e.message,filtrar:()=>{},Date});
vm.runInContext(cut(html,'let descargaPdvPorGuia=new Map()','async function subirDescargaPdvCentro('),ctx);
assert.equal(vm.runInContext('descargaPdvLecturaEstado',ctx),'sin consultar');assert.equal(calls.length,0);
assert(!html.includes('${vistaDescargaPdv(x)}'));assert(!html.includes('asignarDescargasGuias()'));assert(!html.includes('"DÍAS DESDE DESCARGA PDV"'));
(async()=>{
 ctx.invalidarLecturaDescargaPdv();ctx.solicitarFiltroDescargaPdv();assert.equal(calls.length,0);
 state.value='7';ctx.solicitarFiltroDescargaPdv();await new Promise(r=>setTimeout(r,10));assert.equal(calls.length,1);assert.equal(vm.runInContext('descargaPdvLecturaEstado',ctx),'ok');
 assert(ctx.diasDesdeDescargaPdv(guia,Date.parse('2026-12-23T06:00:00Z'))>7);
 ctx.solicitarFiltroDescargaPdv();assert.equal(calls.length,1);
 ctx.invalidarLecturaDescargaPdv();assert.equal(vm.runInContext('descargaPdvPorGuia.size',ctx),0);
 console.log('OK: Municipio/Colonia (carga antigua, nueva y mixta), complemento, trabajador operativo/Track Break y consulta opcional de Descarga PDV.');
})().catch(e=>{console.error(e);process.exit(1)});
