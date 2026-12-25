const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'descarga-pdv.js'),'utf8');
const fragment=source.slice(source.indexOf('const SHARED_VERSION_MESSAGE='),source.indexOf('async function publishSharedData()'));
const conflict='La publicación cambió durante la consulta. Recarga la base compartida.';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const meta=(version,n=4)=>({publicado:true,version,lotes_guias:n,lotes_firmadas:n,lotes_grupos:n});
function make(handler){
 const oldRows=[{guia:'ANTERIOR',pdv:'TEST'}],oldSigned={TEMP:{guia:'TEMP'}};
 const state={raw:oldRows,signed:oldSigned,selected:new Set(['old']),selectedGroups:new Set(['old']),selectedGuides:new Set(['old']),filters:{pdv:new Set(['TEST'])}};
 const ui={},calls=[];
 let pending=0,maxPending=0,rebuilds=0,personalResets=0;
 const ctx=vm.createContext({
  state,sharedVersion:'old',signedCache:null,access:{isAdmin:false,role:'PDV'},
  publishedSigned:{},publishedSignedFiles:[],publishedPdvs:new Map(),publishedGuides:new Map(),
  C:{pdv:x=>x},
  $:id=>ui[id]??=( {textContent:'',checked:false} ),
  fmt:x=>String(x),resetDrill(){},isPersonalOperator:()=>true,resetPersonalSigned(){personalResets++},
  rebuild(){rebuilds++},message(){},
  sharedClient:{async rpc(name,{p_accion:action,p_payload:payload}){
   assert.equal(name,'v16_descarga_pdv_compartido');
   calls.push({action,...payload}); pending++;maxPending=Math.max(maxPending,pending);
   try{return await handler({action,...payload},calls)}finally{pending--}
  }}
 });
 vm.runInContext(fragment,ctx);
 return {ctx,state,oldRows,oldSigned,calls,ui,get pending(){return pending},get maxPending(){return maxPending},get rebuilds(){return rebuilds},get personalResets(){return personalResets},run:()=>ctx.loadSharedData()};
}
const ok=data=>({data,error:null});
const stale=(code='40001')=>({data:null,error:{code,message:conflict}});
const row=({version,tipo,indice})=>({guia:`${version}-${tipo}-${indice}`,pdv:'TEST',version});
function verifyOld(t){assert.equal(t.state.raw,t.oldRows);assert.equal(t.state.signed,t.oldSigned);assert.equal(t.state.selected.size,1);assert.equal(t.rebuilds,0);assert.equal(t.personalResets,0);assert.equal(t.pending,0)}
function verifyVersion(t,version,n){assert.equal(t.state.raw.length,n);assert.ok(t.state.raw.every(r=>r.version===version));assert.ok(Object.values(t.state.signed).every(r=>r.version===version));assert.ok(t.state.groups.every(r=>r.version===version));assert.equal(t.ctx.sharedVersion,version);assert.equal(t.pending,0);assert.equal(t.rebuilds,1);assert.equal(t.personalResets,1);assert.ok(t.maxPending<=3);assert.ok(t.calls.every(c=>['estado','leer'].includes(c.action)))}
(async()=>{
 let t=make(async p=>p.action==='estado'?ok(meta('A',4)):ok({datos:[row(p)]}));
 assert.equal(await t.run(),true);verifyVersion(t,'A',4);assert.equal(t.calls.length,14);
 console.log('OK: versión estable, validación final y máximo tres solicitudes simultáneas');

 for(const code of ['40001','PT409']){
  let version='A',oldFailures=0;
  t=make(async p=>{
   if(p.action==='estado')return ok(meta(version,8));
   if(p.version==='A'&&p.tipo==='guias'&&p.indice===1){version='B';oldFailures++;return stale(code)}
   await delay(p.tipo==='guias'?1:12);
   return p.version!==version?stale(code):ok({datos:[row(p)]});
  });
  assert.equal(await t.run(),true);verifyVersion(t,'B',8);assert.equal(oldFailures,1);
  assert.ok(t.calls.filter(c=>c.version==='A').length<=4);
  const firstB=t.calls.findIndex(c=>c.version==='B');
  assert.ok(t.calls.slice(firstB).every(c=>c.version!=='A'));
  console.log('OK: '+code+' detiene colas obsoletas y reinicia una vez desde versión vigente');
 }
 let n=0;
 t=make(async p=>p.action==='estado'?ok(meta(++n===1?'A':'B',2)):ok({datos:[row(p)]}));
 assert.equal(await t.run(),true);verifyVersion(t,'B',2);
 console.log('OK: cambio detectado después de recibir el último lote');

 t=make(async p=>p.action==='estado'?ok(meta('A',10)):stale());
 await assert.rejects(t.run(),/No se pudo confirmar una nueva versión/);verifyOld(t);
 assert.equal(t.calls.filter(c=>c.action==='leer').length,3);
 assert.equal(t.calls.filter(c=>c.action==='estado').length,2);
 console.log('OK: conflicto con versión sin cambios, sin bucle');

 n=0;
 t=make(async p=>p.action==='estado'?ok(meta(++n===1?'A':'B',10)):stale('PT409'));
 await assert.rejects(t.run(),/volvió a cambiar/);verifyOld(t);
 assert.equal(t.calls.filter(c=>c.action==='leer').length,6);
 assert.equal(t.calls.filter(c=>c.action==='estado').length,2);
 console.log('OK: segunda publicación cambiante, reintento limitado y vista anterior intacta');

 t=make(async p=>p.action==='estado'?ok(meta('A',10)):{error:{code:'42501',message:'Sin permiso'}});
 await assert.rejects(t.run(),/Sin permiso/);verifyOld(t);assert.equal(t.calls.filter(c=>c.action==='estado').length,1);
 console.log('OK: error de permisos, no se reintenta ni se sustituye la vista');

 t=make(async p=>p.action==='estado'?ok(meta('A',10)):ok({}));
 await assert.rejects(t.run(),/lote inválido/);verifyOld(t);
 console.log('OK: respuesta inválida, no se sustituye la vista');

 t=make(async p=>ok({publicado:false,version:null,lotes_guias:0,lotes_firmadas:0,lotes_grupos:0}));
 assert.equal(await t.run(),false);verifyOld(t);assert.equal(t.calls.length,1);
 console.log('OK: sin publicación, se conserva la vista anterior');

 t=make(async p=>p.action==='estado'?ok(meta('A',0)):ok({datos:[]}));
 assert.equal(await t.run(),true);verifyVersion(t,'A',0);assert.equal(t.calls.length,2);
 console.log('OK: publicación válida sin lotes');
})().catch(e=>{console.error(e);process.exitCode=1});
