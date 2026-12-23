const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const bridge=fs.readFileSync(__dirname+'/bridge.js','utf8'),html=fs.readFileSync(__dirname+'/gestion-v2.html','utf8');
const previous=process.argv[2]?fs.readFileSync(process.argv[2],'utf8'):null;
const previousHtml=process.argv[3]?fs.readFileSync(process.argv[3],'utf8'):null;
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j)};
const plain=x=>JSON.parse(JSON.stringify(x));
const now=Date.parse('2026-12-23T20:00:00Z'),date=h=>new Date(now-h*3600000).toISOString();
const pdvs=Array.from({length:60},(_,i)=>'PDV-'+String(i).padStart(2,'0')),catalog=pdvs.map((pdv,i)=>({pdv,area:'AREA-'+i%5,region:'R'+i%2,encargado:'ENC-'+i%10}));
const raw=Array.from({length:14000},(_,i)=>{
 const p=catalog[i%60],point=i%77===0?'UNKNOWN':i%33===0?'JUNIN.CEDIS':p.pdv;
 const cola={pdv:point,fuente:'EXPORTACION GUIAS',fechaEntradaCola:date(i%750),devolucion:i%2?'NO':'POR'};
 return {fila:i+2,guia:'JPE'+String(i).padStart(12,'0'),...p,ultimoPuntoEscaneoExportacion:point,tiempoEntradaExportacion:date(i%750),fechaTrackBreakV2:date(i%190),
 casosResumen:[{pdv:point,categoria:'h360NoDevuelto'},...(i<2000?[{pdv:p.pdv,categoria:'brecha48a120'}]:[])],colaV2:[cola],estado:'PENDIENTE',comentario:'',gestionRevision:0};
});
const key=v=>String(v||'').trim().toUpperCase().replace(/\.PDV$/i,'');
const byPdv=new Map(catalog.map(x=>[x.pdv,x]));
function ctx(source,role,records,mutate){
 let vueltas=0,resolves=0,largest=0,started=performance.now();
 const ha={pdvKey:key,norm:v=>key(v),resolve(v){resolves++;const item=byPdv.get(key(v));return item?{...item,pdvSinResolver:false}:{pdv:key(v),pdvSinResolver:true};},summary(rows){const total={};for(const x of rows)for(const c of x.casosResumen)total[c.categoria]=(total[c.categoria]||0)+1;return total}};
 const c=vm.createContext({window:{},La:records,Ut:{perfil:{rol:role,usuario:'ENC-1',pdvs:['PDV-01'],areas:[],regiones:[]},catalogo:catalog},ha,Kl:()=>({rol:role,usuario:role==='PDV'?'PDV-01':'ENC-1'}),yp:()=>null,Date:class extends Date{static now(){return now}},setTimeout(fn){largest=Math.max(largest,performance.now()-started);vueltas++;return setTimeout(()=>{if(mutate)mutate(c,vueltas);started=performance.now();fn()},0)}});
 vm.runInContext(cut(source,'function a4(','window.XLSX=Hl;'),c);
 const start=source.indexOf('window.refrescarGestionV2=()=>');
 const end=source.indexOf('function Sp(',start);
 vm.runInContext(source.slice(start,end),c);
 return {c,stats:()=>({vueltas,resolves,largest:Math.round(largest)})};
}
async function test(){
 for(const role of ['ADMINISTRADOR','ENCARGADO','PDV']){
  const a=ctx(bridge,role,structuredClone(raw)),b=ctx(previous||bridge,role,structuredClone(raw));
  const esperado=plain(b.c.window.refrescarGestionV2());
  const result=plain(await a.c.window.refrescarGestionV2Async());
  assert.deepEqual(result,esperado,role);
  assert.equal(a.stats().vueltas,Math.ceil(raw.length/160));
  console.log(role+': '+result.guias.length+' guías, '+a.stats().vueltas+' pausas de navegador, resoluciones de ubicación '+b.stats().resolves+' → '+a.stats().resolves+'; resultado idéntico.');
 }
 const c=ctx(bridge,'ADMINISTRADOR',structuredClone(raw),(c,i)=>{if(i===1){c.La[0].comentario='Guardado en medio del cálculo';c.La[0].gestionRevision=1;}});
 const res=await c.c.window.refrescarGestionV2Async();assert.equal(res.guias.find(x=>x.fila===2).comentario,'Guardado en medio del cálculo');assert.equal(res.guias.find(x=>x.fila===2).gestionRevision,1);
 const replace=ctx(bridge,'ADMINISTRADOR',structuredClone(raw),(c,i)=>{if(i===1)c.La=[]});assert.equal(await replace.c.window.refrescarGestionV2Async(),null);
 const logout=ctx(bridge,'ADMINISTRADOR',structuredClone(raw),(c,i)=>{if(i===1)c.Ut=null});assert.equal(await logout.c.window.refrescarGestionV2Async(),null);
 let allow=true;const pause=ctx(bridge,'ADMINISTRADOR',structuredClone(raw),()=>{allow=false});assert.equal(await pause.c.window.refrescarGestionV2Async(()=>allow),null);
 console.log('Cancelación al cambiar fuentes/sesión/pausar y conservación de comentarios concurrentes: OK.');
 const htmlc=vm.createContext({});
 vm.runInContext(cut(html,'function mismosCasosCalculoV1836(','function requiereRecalculoFiltrosTiempoV1836('),htmlc);
 const sample=plain(res.guias.slice(0,5)),same=structuredClone(sample);same[0].v2HorasEntrada+=1;assert.equal(htmlc.mismasGuiasCalculoV1836(sample,same),true);
 same[0].casosResumen[0].categoria='mayor144EnPDV';assert.equal(htmlc.mismasGuiasCalculoV1836(sample,same),false);
 const sameComments=structuredClone(sample);sameComments[0].comentario='distinto';assert.equal(htmlc.mismasGuiasCalculoV1836(sample,sameComments),false);
 console.log('Detección de cambios del detalle: OK.');
 // Validar el temporizador, pausa y repintado en un DOM simulado.
 const state={draw:0,calculate:0,status:'',auto:true,hidden:false,viewHidden:false,now:now,loading:false,relative:false};
 const mockRows=[{fila:2,guia:'A',tipo:'BRECHA',estado:'PENDIENTE',comentario:'',casosResumen:[{pdv:'PDV-01',categoria:'x'}]}];
 const elements={app:{classList:{contains:()=>false}},viewGestion:{classList:{contains:()=>state.viewHidden}},loading:{style:{get display(){return state.loading?'flex':'none'}}},autoCalculoGestion:{get checked(){return state.auto}},btnRecalcularGestion:{},estadoCalculoGestion:{set textContent(v){state.status=v}}};
 const dc=vm.createContext({Date:class extends Date{static now(){return state.now}},document:{get hidden(){return state.hidden},activeElement:null,getElementById:id=>elements[id],querySelector:()=>null,addEventListener:()=>{}},setInterval:()=>{},sesion:{rol:'ADMINISTRADOR'},token:'a',guias:mockRows,resumenBase:{filas:[]},guardadoFuentesEnCurso:false,versionCargaPortal:1,leerUmbralEnCola:()=>168,leerDiasMinimosColaResumen:()=>null,leerMinDiasDescargaPdv:()=>null,ventanaVenceHoyV2:()=>({inicio:0}),conservarClasificacionesComentarios:x=>x,mostrarEstadoV2:()=>{},aplicarFiltrosResumen:()=>state.draw++,window:{async refrescarGestionV2Async(){state.calculate++;return {guias:structuredClone(mockRows),resumen:{filas:[]},calculadoEn:state.now}}},console});
 vm.runInContext(cut(html,'let ultimaActualizacionClasificacionV1836=','</script>'),dc);
 state.now+=60001;await dc.actualizarClasificacionV2();assert.equal(state.calculate,1);assert.equal(state.draw,0);
 state.now+=60001;state.hidden=true;await dc.actualizarClasificacionV2();assert.equal(state.calculate,1);
 state.hidden=false;state.viewHidden=true;await dc.actualizarClasificacionV2();assert.equal(state.calculate,1);
 state.viewHidden=false;state.auto=false;dc.cambiarAutoCalculoGestionV1836();await dc.actualizarClasificacionV2();assert.equal(state.calculate,1);
 await dc.actualizarClasificacionV2(true);assert.equal(state.calculate,2);assert.equal(state.draw,1);
 console.log('No repintar si no cambia el resultado; no calcular en vista oculta; pausa/manual: OK.');
}
function pruebaExcel(source,conCorte){
 let consultas=0,valorQueries=0;
 const el={
  excelSearch:{value:''},excelEntradaDesde:{value:'2026-12-10T00:00'},excelEntradaHasta:{value:''},
  excelFechaExportacionDesde:{value:'2026-12-20'},excelFechaExportacionHasta:{value:'2026-12-23'},
  excelCorteManana:{checked:conCorte}
 };
 const rows=Array.from({length:1200},(_,i)=>({guia:'X'+i,pdv:pdvs[i%60],plazo:new Date(now+(i%100-50)*3600000),tiempoEntradaExportacion:date(i%300),fechaEscaneoExportacion:date(i%120),tipoEscaneoExportacion:i%3?'En ruta':'Firmado',ultimaRazonProblema:'',ultimaOperacion:date(1),empleadoEntrega:'EMP'}));
 const c=vm.createContext({Date:class extends Date{static now(){return now} constructor(...a){super(...(a.length?a:[now]))}},Intl,document:{getElementById(id){consultas++;return el[id]||{value:''}},querySelectorAll(){consultas++;return [{value:'2'}]}},valoresMulti(id){valorQueries++;return id==='excelUltimoEstado'?['En ruta']:id==='excelActualizacion'?['OK']:[]},excelRegistros:rows,excelFiltrados:[],excelBaseResumen:[],excelPagina:1,crearPredicadoHoraProblema:()=>()=>true,estadoActualizacionGuia:()=> 'OK',coincideListaGuias:()=>true,empleadoEntregaVisible:x=>x.empleadoEntrega,coincidePlazoExcel:()=>true,coincideCeldaResumenExcel:()=>true,actualizarFiltroResumenExcel:()=>{},renderExcel:()=>{},actualizarResumenExcel:()=>{},fechaEscaneoValida:v=>{const d=new Date(v);return Number.isNaN(d.getTime())?null:d;}});
 for(const [a,b] of [['function filtrarExcel(){','function formatearDestinoExcel('],['function coincideFechaExportacion(','function cambiarFechaExportacion('],['function coincideEntradaExportacion(','function cambiarEntradaExportacion('],['function corteMananaDiez(','function actualizarEtiquetaCorteManana(']]) vm.runInContext(cut(source,a,b),c);
 c.filtrarExcel();
 return {filas:plain(c.excelFiltrados.map(x=>x.guia)),consultas,valorQueries};
}
if(previousHtml)for(const conCorte of [false,true]){
 const a=pruebaExcel(previousHtml,conCorte),b=pruebaExcel(html,conCorte);
 assert.deepEqual(a.filas,b.filas);assert(b.consultas<20&&b.valorQueries<20);
 console.log('Consulta Excel '+(conCorte?'con corte mañana':'sin corte mañana')+': '+b.filas.length+' filas idénticas; lecturas DOM '+a.consultas+' → '+b.consultas+', consultas menú '+a.valorQueries+' → '+b.valorQueries+'.');
}
test().catch(e=>{console.error(e);process.exit(1)});
