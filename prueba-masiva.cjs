const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/penalidades.html','utf8');
const app=html.split('id="appLogic">')[1].split('</script>')[0];
new vm.Script(app);
const js=app.slice(app.indexOf('// Gestión de varios PDV.'),app.lastIndexOf('    init();'));
async function test(fail){
 const fields={},$=k=>fields[k]??={selectedOptions:[],value:'',checkValidity:()=>true,setAttribute(){},showModal(){this.open=true},close(){this.open=false}};
 const records=['ANC-03','ANC-04','ANC-05','ANC-06','ANC-07'].map((pdv,i)=>({pdv,id:pdv,period:i===4?'2026-12':'2026-11',status:i===2?'finalizado':'en_proceso',isSimulation:i===3,items:null,summary:{count:i===0?502:1}}));
 const calls=[],state={records,slaRates:{}},selectedRecordIds=new Set(records.map(r=>r.id));
 const ctx={state,selectedRecordIds,$,appReady:true,cloudMode:true,catalogCanExecute:()=>true,catalogBusy:false,catalogPending:()=>false,slaRatesSaving:false,cloudPending:false,onlyNonExempt:false,notify:()=>{},periodLabel:x=>x,filteredRecords:()=>records,confirm:()=>true,exoV2BaselineItemsById:new Map(),fmtMoney:n=>n.toFixed(2),fmtCount:String,breachSlaLabel:()=>'-',catalogRows:[{id:'1',actualizado_en:'now',tipo_key:'EXCEDE EL SLA',activo:true,motivo:'Prueba',porcentaje:75,flexible:true}],catalogLoad:async()=>{},catalogType:()=> 'EXCEDE EL SLA',
 fetchStoredRecordItems:async id=>Array.from({length:id==='ANC-03'?502:1},(_,i)=>({id:id+i,tracking:'TEST'+i,latestOperation:i===0?'Salida TR1/2 a destino':i===1?'Entrega':null,pdv:id,penalty:'Excede SLA',cost:10,exemptionPercent:0,retentionPercent:5})),
 exoSupabaseClient:{rpc:async(k,v)=>{assert.equal(k,'pen_masiva_aplicar_34');calls.push(v);if(fail&&calls.length===2)return {error:{message:'Conflicto'}};return {data:v.p_guias.map(x=>({guia_id:x.id,aplicado:v.p_porcentaje,motivo:'Prueba',modificado_en:'now'}))}}}};
 const deps=app.split('\n').filter(s=>/^    (const (escapeHtml|norm|txt) =|function (clampPercent|retentionPercent|exemptionPercent|penaltyAmount|configuredSlaRate|isSlaRateItem|slaSubtypeKey|liquidationAmountValue|slaPdvKey|sumMoney|roundMoney|evaluationStatus|evaluationOptions)\()/.test(s)).join('\n');
 vm.runInNewContext(deps+'\n'+js,ctx);
 await $('open34').onclick();assert(!$('mas34').open);
 selectedRecordIds.delete('ANC-07');await $('open34').onclick();
 assert.equal($('work34').hidden,false,$('ms34').textContent);assert.equal(records[2].items,null);assert.equal(records[3].items,null);
 assert.match($('filter34').innerHTML,/Tipo de operación más reciente/);
 const op=$('mf4');
 op.selectedOptions=[{value:'Salida TR1/2 a destino'}];$('filter34').onchange();
 assert.match($('count34').textContent,/^2 penalidades/);assert.match($('rows34').innerHTML,/Salida TR1.2 a destino/);
 $('all34').checked=true;$('all34').onchange();assert.match($('sum34').innerHTML,/20.00/);
 op.selectedOptions.push({value:'Entrega'});$('filter34').onchange();assert.match($('count34').textContent,/^3 penalidades/);assert.equal($('sum34').innerHTML,'');
 op.selectedOptions=[{value:'Sin dato'}];$('filter34').onchange();assert.match($('count34').textContent,/^500 penalidades/);
 op.selectedOptions=[];$('filter34').onchange();

 const q=$('q34'),report=$('result34');
 q.value='test1\r\nTEST0\tTEST0,TEST499; TEST999';q.oninput();
 assert.match(report.innerHTML,/3 de 4 guías únicas visibles/);assert.match(report.innerHTML,/Repeticiones ignoradas: 1/);assert.match(report.innerHTML,/TEST999/);
 assert.match($('count34').textContent,/^4 penalidades/);assert.doesNotMatch($('rows34').innerHTML,/TEST10/);
 $('all34').checked=true;$('all34').onchange();assert.match($('sum34').innerHTML,/40\.00/);
 op.selectedOptions=[{value:'Entrega'}];$('filter34').onchange();
 assert.match(report.innerHTML,/1 de 4 guías únicas visibles/);assert.match(report.innerHTML,/Ocultas por otros filtros \(2\)/);assert.equal($('sum34').innerHTML,'');
 $('resetQ34').onclick();assert.equal(q.value,'');assert(report.hidden);assert.match($('count34').textContent,/^1 penalidad/);
 op.selectedOptions=[];q.value=Array.from({length:502},(_,i)=>'TEST'+i).join('\n');q.oninput();assert.match(report.innerHTML,/502 de 502/);assert.match($('count34').textContent,/^503 penalidades/);
 q.value='AAA\nBBB';q.oninput();assert($('all34').disabled);assert($('save34').disabled);
 $('q34').value='TEST500';$('q34').oninput();assert.match($('count34').textContent,/^1 penalidad/);
 $('clear34').onclick();$('all34').checked=true;$('all34').onchange();$('reason34').value='1';$('reason34').onchange();
 assert.match($('sum34').innerHTML,/3772.50/);assert.equal(calls.length,0);assert.equal($('save34').disabled,false);
 await $('save34').onclick();
 assert.deepEqual(calls.map(v=>[v.p_registro,v.p_guias.length]),fail?[['ANC-03',500],['ANC-03',2]]:[['ANC-03',500],['ANC-03',2],['ANC-04',1]]);
 assert(calls.every(v=>v.p_guias.every(x=>x.retencion===5)));
 assert.equal(records[0].items.filter(x=>x.exemptionPercent===75).length,fail?500:502);
 assert.equal(records[1].items[0].exemptionPercent,fail?0:75);
 assert.match($('ms34').textContent,fail?/500 de 503/:/503 penalidades confirmadas/);
 console.log($('ms34').textContent);
}
test(false).then(()=>test(true)).catch(e=>{console.error(e);process.exitCode=1});
