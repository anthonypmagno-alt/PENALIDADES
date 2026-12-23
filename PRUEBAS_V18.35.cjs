const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const html=fs.readFileSync(__dirname+'/gestion-v2.html','utf8');
const original=process.argv[2]?fs.readFileSync(process.argv[2],'utf8'):null;
const cuts=[
 ['function pdvsSeleccionadosResumen(', 'let filtrosCasosResumenV1824='],
 ['function tieneCasoColaLarga(', 'let timerFiltroDiasCola='],
 ['function leerUmbralEnCola(', 'function construirResumenGuiasCliente('],
 ['function seleccionesResumen(', 'function celdaResumenSeleccionada('],
 ['function coincideFiltroResumen(', 'function abrirComentario('],
 ['function filtrar(){','function formatearTipo('],
 ['function contarGuiasCriticasDetalle(', 'const CLASIFICACIONES_CRITICAS_COMENTARIO='],
 ['function clavePdvVenceV2(', 'function fechaTrackPorPdvV2('],
 ['function fechaVencimientoMsV2(', 'function ventanaVenceHoyV2('],
 ['function valoresMulti(', 'function cerrarMultis('],
 ['function valorEstadoExportacion(', 'function leerDiasMinimosColaResumen('],
 ['function normalizarLocal(', 'function renderResumenAnterior('],
];
function cut(s,a,b){const start=s.indexOf(a),end=s.indexOf(b,start);assert(start>=0&&end>start,a);return s.slice(start,end);}
const now=Date.parse('2026-12-23T20:00:00Z');
const pdvs=Array.from({length:60},(_,i)=>'PDV-'+String(i).padStart(2,'0'));
const categorias=['enColaLarga','enColaLargaDevuelto','h360NoDevuelto','h720NoDevuelto','h360PorDevolver','h576a600PorDevolver','brecha48a120','brecha96a120','mayor144EnPDV','brechaMenor48EnPDV','brecha96NoLlegado','mayor144NoLlegado'];
const preventivas=['h576a600NoDevuelto','h576a600PorDevolver','brecha96a120','brecha96NoLlegado','h720NoDevuelto','h720PorDevolver','mayor144EnPDV','mayor144NoLlegado'];
const registros=Array.from({length:14000},(_,i)=>{
 const pdv=pdvs[i%60],area='AREA-'+i%5,region='R'+i%2,encargado='ENC-'+i%10;
 const caso={pdv,area,region,encargado,categoria:categorias[i%12]};
 const casosResumen=[caso];
 if(i<2000)casosResumen.push({...caso,pdv:pdvs[(i+1)%60],categoria:'brecha96a120'});
 if(i%97===0)casosResumen.push({...caso});
 return {fila:i+2,guia:'JPE'+String(i).padStart(12,'0'),pdv,area,region,encargado,casosResumen,estado:'PENDIENTE',tipo:'BRECHA',tiempoEntradaExportacion:new Date(now-(i%250)*3600000).toISOString(),dpto:'JUNIN',prov:'HUANCAYO',dsto:i%2?'CHUPACA':'HUANCAYO',tipoEscaneoExportacion:'En ruta',comentario:i%4?'Prueba':'',comentarioGestionEncargado:'',fr:''};
});
function run(source,scenario){
 const menus=scenario.menus||{},queries={pdv:0,umbral:0},f={regiones:new Set(menus.sRegion||[]),areas:new Set(menus.sArea||[]),encargados:new Set(menus.sEncargado||[])};
 const doc={querySelectorAll(q){const id=q.match(/^#(.+)Menu input/);if(!id)return [];if(id[1]==='sPdvSeleccionados')queries.pdv++;return (menus[id[1]]||[]).map(value=>({value}));},getElementById(id){if(id==='sUmbralEnCola'){queries.umbral++;return {value:String(scenario.umbral||168)};}return {value:''};}};
 const c=vm.createContext({document:doc,Date:class extends Date{static now(){return now}},guias:registros,filtradas:[],filtradasParaResumenComentario:[],filtroResumenActivo:scenario.seleccion||null,filtroComentarioJerarquiaActivo:null,filasPermitidasResumen:new Set(registros.map(x=>x.fila)),filasVisiblesSeleccion:null,resumenComentarioAgrupadoCache:null,filtrosCasosResumenV1824:f,soloVencenHoyV2:!!scenario.vence,CATEGORIAS_PREVENTIVO_CRITICO_V2:preventivas,CATEGORIA_VENCE_HOY_V2:'venceHoy1730',destinosMultiEstado:{},leerDiasMinimosColaResumen:()=>null,leerMinDiasDescargaPdv:()=>null,crearPredicadoHoraProblema:()=>()=>true,crearPredicadosFechasGestion:()=>({cumpleEntrada:()=>true,cumpleFecha:()=>true}),coincideListaGuias:()=>true,estadoActualizacionGuia:()=>'',renderResumenComentarioEncargado:()=>{},renderGuias:()=>{},actualizarTarjetas:()=>{},guiaVenceHoyVisibleV2:x=>x.fila%2===0,coincideVenceHoyV2:(x,c)=>x.fila%2===0&&preventivas.includes(c.categoria)});
 for(const [a,b] of cuts)vm.runInContext(cut(source,a,b),c);
 if(source.includes("function prepararSeleccionResumenV1835("))vm.runInContext(cut(source,"function prepararSeleccionResumenV1835(","function coincideFiltroResumen("),c);
 const start=performance.now();vm.runInContext('filtrar()',c);
 const ms=Math.round(performance.now()-start);
 const rows=Array.from(c.filtradas,x=>x.fila);
 const indicadores=JSON.parse(JSON.stringify(c.indicadoresCriticosDetalle(c.filtradas)));
 const ref={guiasPreventivas:c.contarGuiasCriticasDetalle(c.filtradas,preventivas.slice(0,4)),guiasBrechaEnPDV:c.contarGuiasCriticasDetalle(c.filtradas,['mayor144EnPDV']),guiasBrechaNoLlegados:c.contarGuiasCriticasDetalle(c.filtradas,['mayor144NoLlegado']),guiasColaLargaNoDevuelto:c.contarGuiasCriticasDetalle(c.filtradas,['h720NoDevuelto']),guiasColaLargaPorDevolver:c.contarGuiasCriticasDetalle(c.filtradas,['h720PorDevolver'])};
 assert.deepEqual(indicadores,ref);
 return {rows,indicadores,queries,ms};
}
const escenarios=[
 {nombre:'Sin selección'},
 {nombre:'PDV / crítico',seleccion:[{pdv:pdvs[3],categoria:'totalCritico'}]},
 {nombre:'Región (30 PDV)',seleccion:[{grupo:'R0',pdvs:pdvs.filter((_,i)=>i%2===0),categoria:'totalCasos'}]},
 {nombre:'Total informativo 168',seleccion:[{pdv:'',categoria:'enColaLarga'}]},
 {nombre:'Total devuelto 120',umbral:120,seleccion:[{pdv:'',categoria:'enColaLargaDevuelto'}]},
 {nombre:'Multiselección + filtros',menus:{sPdvSeleccionados:pdvs.slice(0,15),sColoniaDestino:['HUANCAYO']},seleccion:[{pdv:pdvs[9],categoria:'h360PorDevolver'},{grupo:'R0',pdvs:pdvs.filter((_,i)=>i%2===0),categoria:'totalCasos'}]},
 {nombre:'Vencen hoy',vence:true,seleccion:[{pdv:'',categoria:'venceHoy1730'}]}
];
for(const caso of escenarios){
 const resultado=run(html,caso);
 assert.equal(resultado.queries.pdv,1,caso.nombre);
 assert.equal(resultado.queries.umbral,1,caso.nombre);
 if(original){
  const previo=run(original,caso);
  assert.deepEqual(resultado.rows,previo.rows,caso.nombre);
  assert.deepEqual(resultado.indicadores,previo.indicadores,caso.nombre);
  console.log(caso.nombre+': '+resultado.rows.length+' guías, consultas PDV '+previo.queries.pdv+' → '+resultado.queries.pdv+', umbral '+previo.queries.umbral+' → '+resultado.queries.umbral+' (VM '+previo.ms+' → '+resultado.ms+' ms)');
 }else console.log(caso.nombre+': '+resultado.rows.length+' guías; 1 consulta PDV, 1 consulta umbral');
}
console.log('OK: 14,000 guías, 2,000 asociaciones adicionales de Tracking; selección, alcance, umbral, indicadores y filtros.');
