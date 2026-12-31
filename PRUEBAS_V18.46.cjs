// Pruebas con datos ficticios. No se necesita conexión a Supabase.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const pc=path.basename(__dirname)==='tests';
const dir=pc?path.join(__dirname,'../web'):__dirname;
const read=n=>fs.readFileSync(path.join(dir,n),'utf8');
const ui=vm.createContext({confirm:()=>false});
vm.runInContext(read('junin-cedis.js'),ui);
const {inspect,prepare,preserve}=ui.CedisJunin46;
const area='Junín/胡宁',region='R4-Centro/秘鲁中',id='JUNIN.CEDIS';
const head=['NOMBRE SIMPLE','NOMBRE.SIMPLE2','Área 区域1','Región','ENCARGADO','Código','name 名称'];
const base=[head,['JUN-04.pdv','',area,region,'TEST'],['JUN-05','',area,region,'OTRO'],['ANC-03','','Ancash',region,'OTRO']];
const orig=JSON.stringify(base);
assert(!prepare(base,true).rows);
const plan=inspect(base),rows=plan.rows;
assert.equal(plan.samples,2);
assert.equal(rows.length,base.length+1);
assert.equal(JSON.stringify(base),orig);
assert.equal(rows.at(-1)[0],id);
assert.equal(rows.at(-1)[2],area);
assert.equal(rows.at(-1)[3],region);
assert.equal(rows.at(-1)[4],'');
assert(!inspect(rows).changed);
assert(!prepare(rows,true).rows);
assert.throws(()=>inspect([...rows,rows.at(-1)]),/varias filas/);
assert.throws(()=>inspect([...base,['OTRO','JUNIN.CEDIS']]),/alias/);
assert.throws(()=>inspect([...base,['JUN-03','',area,'R2']]),/distintas/);
assert.throws(()=>inspect([...base,[id,'','Otra área',region]]),/otra área/);
assert.throws(()=>inspect([...base,[id,'',area,'R3']]),/región actual/);
assert.throws(()=>inspect([head,base.at(-1)]),/No se encontró/);
const fix=inspect([...base,[id,'CEDIS-J','JUNÍN · CEDIS','Centros de distribución','RESP','ABC123','Ficha']]);
assert(fix.changed&&!fix.created);
assert.equal(fix.rows.at(-1)[4],'RESP');
assert.throws(()=>preserve(base,fix.rows),/canceló/);
assert.throws(()=>preserve([...base,['CEDIS-J','','Otro','R1']],fix.rows),/alias anterior/);
assert.throws(()=>preserve([...rows,rows.at(-1)],fix.rows),/varias fichas/);
ui.confirm=()=>true;
assert(prepare(base,false).rows);
const reordered=base.map(r=>[r[5],...r.slice(0,5),r[6]]);
const kept=preserve(reordered,fix.rows);
assert.equal(kept.at(-1)[0],'ABC123');
assert.equal(kept.at(-1)[1],id);
assert.equal(kept.at(-1)[5],'RESP');
assert.equal(kept.at(-1)[6],'Ficha');
assert.equal(preserve(rows,fix.rows),rows);
function worker(file){
 const c=vm.createContext({console,Date,structuredClone});c.self=c;c.window=c;
 c.importScripts=(...names)=>names.forEach(n=>vm.runInContext(read(n),c,{filename:n}));
 c.postMessage=x=>c.out=x;c.importScripts(file);return c;
}
const w=worker('process-worker.js');
const now=Date.parse('2026-12-30T15:00:00Z'),stamp=h=>new Date(now-h*3600000).toISOString();
const tracking=[['Número de Guía','Último punto de operación','Tipo de operación más reciente','Duración del tiempo de espera','Último tiempo de funcionamiento','Punto de entrega','Nombre de la siguiente parada'],
 ...[47,48,96,120].map(h=>['PRUEBA'+h,'JUNIN.Cedis|PE12000','Salida TR1/2 a destino',h,stamp(h),'JUN-04','Callao.SC'])];
const exp=[['Número de guía','Punto de entrega','Empleado de entrega','Colonia de destino','Tiempo de entrada','Punto de escaneo más reciente','Estatus de firma','Identificación de transferencia y devolución','Tiempo del escaneo más reciente','Tipo de escaneo más reciente'],['PRUEBA-COLA','JUN-04','REP','TEST',stamp(400),id,'PENDIENTE','NO DEVUELTO',stamp(12),'En ruta']];
w.onmessage({data:{gestionV2:true,sources:{'PDV LISTA':rows,'TRACK BREAK':tracking,'EXPORTACION GUIAS':exp}}});
assert(!w.out.error,w.out.error);
const {records,catalog}=w.out;
assert.equal(catalog.filter(p=>p.pdv===id&&p.area===area&&p.region===region).length,1);
assert.equal(records.length,5);
assert(records.every(r=>r.pdv===id&&r.area===area&&r.region===region));
const web=read('bridge.js');
const cut=(a,b)=>{const i=web.indexOf(a),j=web.indexOf(b,i);assert(i>=0&&j>i);return web.slice(i,j)};
const code=cut('function regionJuninImportacionV2','function fo(')+cut('function esRutaJuninCallaoV2','window.XLSX=Hl');
for(const [p,expected] of [[{areas:[area]},5],[{pdvs:[id]},5],[{areas:['Ancash']},0],[{pdvs:['JUN-04']},0],[{},0]]){
 const perfil={rol:'ENCARGADO',usuario:'PRUEBA',pdvs:[],areas:[],regiones:[],...p};
 const authorized=catalog.filter(c=>perfil.areas.includes(c.area)||perfil.pdvs.includes(c.pdv));
 const ha=w.Ke({'PDV LISTA':[head,...authorized.map(c=>[c.pdv,'',c.area,c.region,c.encargado])]});
 const ctx=vm.createContext({Ut:{catalogo:authorized,perfil},ha,yp:v=>authorized.find(c=>ha.pdvKey(v)===c.pdv)});
 vm.runInContext(code,ctx);
 function check(r){
  const cases=r.guias.flatMap(x=>x.casosResumen).filter(c=>c.pdv===id);
  assert.equal(cases.length,expected);
  if(expected)assert.deepEqual(Array.from(cases,x=>x.categoria).sort(),['brechaMenor48Salida','brecha48Salida','brecha96Salida','brecha120Salida','h576a600NoDevuelto'].sort());
 }
 check(ctx.uo(structuredClone(records),now,perfil));
 if(pc){
   const classifier=worker('clasificacion-desktop-worker.js');
   classifier.onmessage({data:{registros:structuredClone(records),catalogo:authorized,perfil,perfilReal:perfil,ahora:now}});
   assert(classifier.out.ok,classifier.out.error);check(classifier.out.result);
 }
}
console.log('JUNIN.CEDIS · ficha única, asignación directa, acceso por área, exclusiones, cuatro tramos de salida a Callao y cola larga OK.');
