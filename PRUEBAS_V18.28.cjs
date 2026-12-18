const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), path = require('node:path');
const src = file => fs.readFileSync(path.join(__dirname,file),'utf8');
const worker = src('process-worker.js');
const bridge = src('bridge.js');
const html = src('gestion-v2.html');
const cut=(s,from,to)=>{let a=s.indexOf(from), b=s.indexOf(to,a+from.length);assert(a>=0&&b>a,from);return s.slice(a,b)};
function run(sources,now,role='ADMINISTRADOR',pdvs=[]){
 let out;
 const wc=vm.createContext({self:{postMessage:r=>out=r}});
 vm.runInContext(worker,wc);
 wc.self.onmessage({data:{sources}});
 assert(!out.error,out.error);
 const ha=vm.runInContext('Ke('+JSON.stringify(sources)+')',wc);
 const bc=vm.createContext({ha,Ut:{perfil:{rol:role,pdvs,areas:[],regiones:[]},catalogo:out.catalog},Kl:()=>({rol:role,usuario:pdvs[0]||'ADMIN'}),yp:()=>null});
 vm.runInContext(cut(bridge,'function a4(','window.XLSX=Hl;'),bc);
 const data=bc.uo(out.records,now,{rol:role,usuario:pdvs[0]||'ADMIN'});
 return {raw:out.records,guias:data.guias};
}
const now=Date.parse('2026-12-18T12:09:57-05:00'), hours=n=>new Date(now-n*3600000-5*3600000).toISOString().slice(0,19).replace('T',' ');
const headers=['Número de Guía','Tiempo de entrada','Tiempo del escaneo más reciente','Punto de escaneo más reciente','Punto de entrega','Identificación de transferencia y devolución','Estatus de firma'];
const row=(id,h,point,state,sign='NO FIRMADO')=>[id,hours(h),hours(1),point,'ABC-01.pdv',state,sign];
const sources={'PDV LISTA':[['NOMBRE SIMPLE','NOMBRE.SIMPLE2','Área 区域1','Región','ENCARGADO'],['ABC-01','ABC-01.pdv','CENTRO','JUNIN','ENC 1'],['ABC-02','ABC-02.pdv','NORTE','ANCASH','ENC 2']], 'EXPORTACION GUIAS':[headers,
 row('A',1,'ABC-01.pdv','NO DEVUELTO'),row('B',130,'ABC-01.pdv','DEVUELTO'),row('C',167,'CEDIS.UNKNOWN','NO DEVUELTO'),row('D',168,'ABC-01.pdv','NO DEVUELTO'),row('E',10,'ABC-01.pdv','DEVUELTO','FIRMADO'),row('F',-1,'ABC-01.pdv','NO DEVUELTO'),row('G',119,'ABC-02.pdv','DEVUELTO'),row('H',20,'Callao.SC','NO DEVUELTO'),row('I',20,'CEDIS.UNKNOWN','DEVUELTO'),row('J',170,'CEDIS.UNKNOWN','NO DEVUELTO') ]};
const info=['enColaLarga','enColaLargaDevuelto'];
function counts(rows){const c={};for(const x of rows)for(const k of x.casosResumen)c[k.categoria]=(c[k.categoria]||0)+1;return c;}
function ui(rows,umbral){
 const ctx=vm.createContext({document:{getElementById:()=>({value:String(umbral)})},resumenBase:{filas:[]},Date:class extends Date{static now(){return now}},filasPermitidasResumen:new Set(rows.map(x=>Number(x.fila))),filtrosCasosResumenV1824:{regiones:new Set(),areas:new Set(),encargados:new Set()},soloVencenHoyV2:false,CATEGORIAS_PREVENTIVO_CRITICO_V2:[],CATEGORIA_VENCE_HOY_V2:'venceHoy1730'});
 for(const [from,to] of [['function leerUmbralEnCola(','function prepararFiltrosGuiaResumen('],['function cumpleAlcanceCasoResumenV1824(','function cumpleFiltrosGuiaResumen('],['function construirResumenGuiasCliente(','function alternarSoloNoFinalizadas('],['function nombreAreaResumen(','function filaCabeceraArea('],['function normalizarLocal(','function renderResumenAnterior('],['function fechaVencimientoMsV2(','function ventanaVenceHoyV2('],['function clavePdvVenceV2(','function fechaTrackPorPdvV2('],['function coincideFiltroResumenIndividual(','function abrirComentario(']]) vm.runInContext(cut(html,from,to),ctx);
 const res=ctx.construirResumenGuiasCliente(rows,ctx.filtrosCasosResumenV1824);
 for(const cat of info){
  assert.equal(res.total[cat],rows.filter(x=>ctx.coincideFiltroResumenIndividual(x,{pdv:'',categoria:cat})).length);
 }
 return res.total;
}
const admin=run(sources,now), c=counts(admin.guias);
console.log('Simulación (administrador):',c);
assert.equal(c.enColaLarga,3);
assert.equal(c.enColaLargaDevuelto,3);
assert.equal(c.h360NoDevuelto,1);
assert.equal(c.h360PorDevolver,1);
assert(!admin.guias.some(x=>['E','F','J'].includes(x.guia)));
assert(admin.guias.find(x=>x.guia==='C').casosResumen.every(x=>info.includes(x.categoria)&&x.area==='PUNTOS SIN CATÁLOGO'));
const p=run(sources,now,'PDV',['ABC-01']);
assert.equal(counts(p.guias).enColaLarga,1);
assert.equal(counts(p.guias).enColaLargaDevuelto,1);
assert(!p.guias.some(x=>['C','G','H','I'].includes(x.guia)));
const total168=ui(admin.guias,168),total120=ui(admin.guias,120);
assert.equal(total168.enColaLarga,3);assert.equal(total168.enColaLargaDevuelto,3);
assert.equal(total120.enColaLarga,2);assert.equal(total120.enColaLargaDevuelto,2);
assert.equal(total168.total,2);assert.equal(total120.total,2);assert.equal(total168.guiasUnicas,2);
console.log('Pruebas sintéticas, filtros por PDV, umbrales, selección y totales: OK.');
// Junin CEDIS: all operational tiers are kept, use original location and do not assign to destination.
const cedisSources=JSON.parse(JSON.stringify(sources));
cedisSources['PDV LISTA'].push(['JUN-04','JUN-04.PDV','JUNIN ÁREA','R4','ENC JUNIN']);
cedisSources['EXPORTACION GUIAS'].push(row('CED1',80,'JUNIN.CEDIS','NO DEVUELTO'),row('CED2',130,'Junín CEDIS','DEVUELTO'),row('CED3',180,'JUNIN.CEDIS','NO DEVUELTO'),row('CED4',30,'JUNIN.CEDIS','NO DEVUELTO','FIRMADO'));
let cedAdmin=run(cedisSources,now);
const cedRows=cedAdmin.guias.filter(g=>g.guia.startsWith('CED'));
assert.equal(cedRows.length,3);
assert.equal(counts(cedRows).enColaLarga,1);
assert.equal(counts(cedRows).enColaLargaDevuelto,1);
assert.equal(counts(cedRows).h360PorDevolver,1);
assert.equal(counts(cedRows).h360NoDevuelto,1);
assert(cedRows.every(g=>g.casosResumen.every(c=>c.pdv==='JUNIN.CEDIS'&&c.region==='R4'&&c.area==='JUNIN ÁREA')));
assert(cedAdmin.raw.filter(g=>g.guia.startsWith('CED')).every(g=>g.region==='Centros de distribución'));
assert(!run(cedisSources,now,'PDV',['ABC-01']).guias.some(g=>g.guia.startsWith('CED')));
assert(!run(cedisSources,now,'ENCARGADO',['JUN-04']).guias.some(g=>g.guia.startsWith('CED')));
const withCatalog=JSON.parse(JSON.stringify(cedisSources));
withCatalog['PDV LISTA'].push(['JUNIN.CEDIS','JUNIN CEDIS','JUNIN ÁREA','R4','ENC JUNIN']);
assert.equal(run(withCatalog,now,'PDV',['JUNIN.CEDIS']).guias.filter(g=>g.guia.startsWith('CED')).length,3);
// Verify visual grouping order matches all data cells and both headers have 4 columns.
assert(html.includes('class="grupo-cola-no" colspan="4"')&&html.includes('class="grupo-cola-devuelto" colspan="4"'));
assert(html.includes("['enColaLarga','h360NoDevuelto','h576a600NoDevuelto','h720NoDevuelto','enColaLargaDevuelto','h360PorDevolver'"));
console.log('JUNIN.CEDIS: agrupación, niveles operativos y permisos simulados OK.');

if(process.argv[2]){
 const actual=run(JSON.parse(fs.readFileSync(process.argv[2],'utf8')),now);
 const tot168=ui(actual.guias,168),tot120=ui(actual.guias,120);
 console.log('Excel real a las 12:09:57, con catálogo simulado:',{raw:actual.raw.length,info168:[tot168.enColaLarga,tot168.enColaLargaDevuelto],info120:[tot120.enColaLarga,tot120.enColaLargaDevuelto],totalOperativo:tot168.total});
 assert.equal(tot168.enColaLarga,7010);assert.equal(tot168.enColaLargaDevuelto,7);
 assert.equal(tot120.enColaLarga,5472);assert.equal(tot120.enColaLargaDevuelto,0);
 const cedActual=actual.guias.filter(g=>g.casosResumen.some(c=>c.pdv==='JUNIN.CEDIS'));
 const ced=counts(cedActual);
 console.log('JUNIN.CEDIS:',{raw:actual.raw.filter(g=>g.ultimoPuntoEscaneoExportacion==='JUNIN.CEDIS').length,conteos:ced});
 assert.equal(ced.enColaLarga,910);
 assert.equal((ced.enColaLargaDevuelto||0),0);
 assert.equal(ced.h360NoDevuelto,8);
 assert.equal(ced.h360PorDevolver,38);
 assert.equal(tot168.total,2735);

}
