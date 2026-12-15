// Pruebas sin conexión: node PRUEBAS_CONTRASENA.cjs
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync(__dirname+'/supabase/functions/v16-admin-password/index.ts','utf8').replace(/^import .*?;\n/,'').replace('body: Record<string, unknown>','body');
async function run({token='jwt',role='ADMIN',input={usuario:'TEST-PDV',password:'Prueba-ficticia-123'},reject=false,auditFail=false,method='POST'}={}){
 let handler,calls=[];const client={auth:{getUser:async t=>t==='jwt'?{data:{user:{id:'actor'}}}:{error:{message:'invalid'}},admin:{updateUserById:async(id,attrs)=>{calls.push(['update',id,Object.keys(attrs)]);return reject?{error:{message:'test'}}:{data:{user:{id}}};}}},rpc:async(name,args)=>{calls.push([name,args]);if(name.endsWith('authorize'))return role==='ADMIN'?{data:'target'}:{error:{code:role==='MISSING'?'22023':'42501'}};return auditFail?{error:{}}:{data:null};}};
 vm.runInNewContext(code,{Deno:{env:{get:()=> 'mock'},serve:f=>handler=f},createClient:()=>client,Response,Request,TextEncoder,crypto:require('node:crypto').webcrypto});
 const req=new Request('https://example.invalid',{method,headers:token?{Authorization:'Bearer '+token}:{},...(method==='POST'?{body:JSON.stringify(input)}:{})});const res=await handler(req);return {status:res.status,body:res.status===204?null:await res.json(),calls};
}
(async()=>{
 let r=await run();assert.equal(r.status,200);assert.equal(r.body.ok,true);assert.deepEqual(r.calls.map(x=>x[0]),['v16_password_reset_authorize','update','v16_password_reset_result']);assert.equal(r.calls[1][1],'target');assert.deepEqual(r.calls[1][2],['password']);assert(!JSON.stringify(r.calls).includes('Prueba-ficticia-123'));
 for(const opts of [{token:''},{token:'bad'},{role:'PDV'},{role:'ENCARGADO'},{role:'INACTIVO'},{role:'MISSING'},{input:{usuario:'TEST',password:'short'}},{input:{usuario:'TEST',password:'é'.repeat(40)}}]){r=await run(opts);assert(r.status>=400);assert(!r.calls.some(x=>x[0]==='update'));}
 r=await run({reject:true});assert.equal(r.status,422);assert.equal(r.calls.at(-1)[1].p_ok,false);
 r=await run({auditFail:true});assert.equal(r.body.ok,true);assert.equal(r.body.audit_warning,true);
 r=await run({method:'OPTIONS',token:''});assert.equal(r.status,204);
 console.log('OK: autorización, rechazo, validación de contraseña, actualización exclusiva de password, auditoría y CORS (simulados).');
})().catch(e=>{console.error(e);process.exitCode=1;});
