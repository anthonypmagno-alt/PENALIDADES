/* Facturación V4.0 — enlace de solo lectura a Penalidades. */
(function(root){'use strict';
const normPDV=v=>root.FacturacionMotor.normalizePDV(v),clean=v=>String(v??'').trim(),norm=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase(),cents=n=>Math.round((Number(n)+Number.EPSILON)*100),sol=n=>n/100;
const P=()=>root.PenalidadesExcelAgrupaciones;
const validPeriod=p=>/^\d{4}-(0[1-9]|1[0-2])$/.test(p);
const isReal=r=>!P().isSimulation(r)&&!/^SIM(?:ULACION|ULATION)?[-_:]/i.test(clean(r.id));
function integer(v,label){if(v==null||v===''||!Number.isSafeInteger(Number(v))||Number(v)<0)throw Error('Dato de penalidades inválido: '+label);return Number(v);}
function amount(v,label){if(v==null||v===''||!Number.isFinite(Number(v))||Number(v)<0||!Number.isSafeInteger(cents(v)))throw Error('Monto de penalidades inválido: '+label);return cents(v);}
function normalizedRecord(r){
 const id=clean(r.id),pdv=normPDV(r.pdv),period=clean(r.period),s=r.summary;
 if(!id||!pdv||!validPeriod(period)||!s)throw Error('Liquidación de penalidades sin clave o resumen válido.');
 const count=integer(s.count,'cantidad '+pdv),original=amount(s.total,'base '+pdv),exempt=amount(s.exempt,'exoneración '+pdv);
 const base=r.penaltyTotalAdjustment==null||clean(r.penaltyTotalAdjustment)===''?original:amount(r.penaltyTotalAdjustment,'ajuste '+pdv);
 return {id,pdv,sourcePDV:clean(r.pdv),period,status:clean(r.status)||'pendiente',updatedAt:clean(r.updatedAt),count,original,base,exempt,final:Math.max(0,base-exempt),source:r};
}
function recordsFor(state,periods){const real=state.records.filter(isReal),seen=new Set(),result=real.filter(r=>periods.includes(r.period)).map(normalizedRecord);
 for(const r of result){const key=r.period+'|'+r.pdv;if(seen.has(key))throw Error('PDV duplicado en Penalidades: '+key+'. Revisa las liquidaciones antes de vincular.');seen.add(key);}
 for(const p of periods)if(!result.some(r=>r.period===p))throw Error('No existen liquidaciones reales para el periodo vinculado '+p+'. No se aplicará cero automáticamente.');
 return result.sort((a,b)=>a.period.localeCompare(b.period)||a.pdv.localeCompare(b.pdv));
}
function aggregate(records){return records.reduce((a,r)=>{for(const k of ['count','original','base','exempt','final'])a[k]+=r[k];return a;},{count:0,original:0,base:0,exempt:0,final:0});}
function stableJSON(x){return JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);}
function signature(records){return JSON.stringify(records.map(({id,pdv,period,status,updatedAt,count,original,base,exempt,final})=>[id,pdv,period,status,updatedAt,count,original,base,exempt,final]));}
function buildRecord(r,items,rates){
 if(items.length!==r.count)throw Error('Cantidad de penalidades cambió para '+r.pdv+' '+r.period+'. Actualiza y reintenta.');
 const seen=new Set(),groups=new Map(),rows=[];let raw=0,ex=0;const allGuides=new Set();
 for(const x of items){const id=clean(x.id);if(!id||seen.has(id))throw Error('Penalidad sin ID o duplicada para '+r.pdv);seen.add(id);
  if(normPDV(x.pdv)!==r.pdv||clean(x.period)!==r.period)throw Error('El detalle no corresponde a '+r.pdv+' '+r.period);
  const cost=P().appliedCost(x,r.source,rates),pct=P().getItemPercent(x);if(!Number.isFinite(cost)||cost<0)throw Error('Monto por guía inválido.');
  const exc=cost*pct/100,fin=cost-exc;raw+=cost;ex+=exc;
  const type=clean(x.penalty)||'Sin tipo',reason=clean(x.reason)||'Sin motivo de decisión',key=JSON.stringify([norm(type),norm(reason)]),guide=clean(x.tracking);
  let g=groups.get(key);if(!g){g={type,reason,ids:new Set(),count:0,raw:0,ex:0,fin:0};groups.set(key,g);}g.count++;if(guide){g.ids.add(guide);allGuides.add(guide);}g.raw+=cost;g.ex+=exc;g.fin+=fin;
  rows.push(P().guideRow(x,r.source,'',cost));
 }
 const original=cents(raw),exempt=cents(ex);
 if(original!==r.original||exempt!==r.exempt)throw Error('Los importes del detalle no coinciden con el resumen guardado para '+r.pdv+' '+r.period+' (base '+sol(original).toFixed(2)+' / '+sol(r.original).toFixed(2)+', exonerado '+sol(exempt).toFixed(2)+' / '+sol(r.exempt).toFixed(2)+'). Revisa montos SLA y sincronización de Penalidades. No se aplicará un descuento inconsistente.');
 const detail=[...groups.values()].map(g=>({type:g.type,reason:g.reason,count:g.count,guides:g.ids.size,original:cents(g.raw),base:cents(g.raw),exempt:cents(g.ex),final:cents(g.fin)})).sort((a,b)=>a.type.localeCompare(b.type,'es')||a.reason.localeCompare(b.reason,'es'));
 const subtotal=aggregate(detail);if(['original','base','exempt','final'].some(k=>subtotal[k]!==r[k]))detail.push({type:'AJUSTE / CONCILIACIÓN',reason:'Ajuste total del PDV y diferencias de redondeo (no es una guía)',count:0,guides:0,original:r.original-subtotal.original,base:r.base-subtotal.base,exempt:r.exempt-subtotal.exempt,final:r.final-subtotal.final});
 const {source,...rest}=r;return {...rest,uniqueGuides:allGuides.size,groups:detail,rows};
}
async function rpc(client,name,args={}){const {data,error}=await client.rpc(name,args);if(error)throw Error(error.message||String(error));return data;}
async function control(client,period,action='listar',extra={}){return rpc(client,'facturacion_penalidades_v4',{p_accion:action,p_periodo:period,...extra});}
async function state(client){const data=await rpc(client,'penalidades_obtener_resumen');if(!Array.isArray(data?.records))throw Error('Respuesta inválida del resumen de Penalidades.');return data;}
async function snapshot(client,period,pdvs=null,summaryOnly=false){const x=await control(client,period,summaryOnly?'resumen':'snapshot',pdvs?{p_datos:[...pdvs]}:{});if(x?.datos?.periodo!==period||!Array.isArray(x.datos.registros))throw Error('Cierre de penalidades no válido.');return {...x.datos,cerrado_en:x.cerrado_en};}
async function load(client,period,initial=null){const links=initial||await control(client,period);if(!Array.isArray(links?.periodos))throw Error('Respuesta de vínculos inválida.');
 if(!links.autorizado){if(links.periodos.length)throw Error('Este periodo tiene penalidades vinculadas; necesitas acceso a Penalidades.');return {period,links,available:[],records:[]};}
 if(links.cerrado_en){const snap=await snapshot(client,period,null,true);return {period,links,available:[],records:snap.registros};}
 const data=await state(client),available=[...new Set(data.records.filter(isReal).map(r=>r.period).filter(validPeriod))].sort().reverse();
 return {period,links,available,records:recordsFor(data,links.periodos)};
}
async function readItems(client,r,progress){const items=[];for(let offset=0;;offset+=500){const data=await rpc(client,'penalidades_obtener_items',{p_record_key:r.id,p_offset:offset,p_limit:500});if(!Array.isArray(data))throw Error('Detalle de Penalidades inválido.');
 if(data.length){const meta=await client.rpc('pen_catalogo_info',{p_ids:data.map(x=>String(x.id))});if(meta.error){if(!['PGRST202','42883'].includes(meta.error.code))throw Error('No se pudo consultar auditoría de catálogo: '+meta.error.message);}else{const m=new Map((meta.data||[]).map(x=>[String(x.guia_id),x]));for(const x of data)x.catalogDecision=m.get(String(x.id))||null;}}
 items.push(...data);if(items.length>r.count)throw Error('El detalle cambió durante la lectura.');progress?.(`${r.pdv} · ${r.period}: ${items.length}/${r.count} penalidades`);if(data.length<500)break;if(offset>=500000)throw Error('Límite de lectura alcanzado.');}return items;}
async function materialize(client,loaded,pdvs=null,progress){if(loaded.links.cerrado_en)return snapshot(client,loaded.period,pdvs);
 const subset=loaded.records.filter(r=>!pdvs||pdvs.has(r.pdv));const rates=subset.length?await P().loadRates(client):{},registros=[];
 for(const r of subset)registros.push(buildRecord(r,await readItems(client,r,progress),rates));
 if(loaded.links.periodos.length){const latest=await control(client,loaded.period);if(latest.cerrado_en||JSON.stringify(latest.periodos)!==JSON.stringify(loaded.links.periodos))throw Error('Los vínculos cambiaron durante la consulta. Actualiza y reintenta.');const current=recordsFor(await state(client),latest.periodos);if(signature(current)!==signature(loaded.records))throw Error('Las penalidades cambiaron durante la consulta. Actualiza y reintenta.');if(subset.length&&stableJSON(await P().loadRates(client))!==stableJSON(rates))throw Error('Los montos SLA cambiaron durante la lectura. Reintenta.');}
 return {version:1,periodo:loaded.period,periodos:loaded.links.periodos,consultado_en:new Date().toISOString(),registros};}
function scoped(snapshot,pdvs){return {...snapshot,registros:snapshot.registros.filter(r=>pdvs.has(r.pdv))};}
function financialRows(billingDetails,records,fullCounts=null,groupFor=()=>'',includeAll=true){const by=new Map();for(const r of billingDetails){const p=normPDV(r.pdv);let a=by.get(p);if(!a){a={pdv:p,group:groupFor(p),count:0,pending:0,net:0};by.set(p,a);}a.count++;if(r.neto==null)a.pending++;else a.net+=Number(r.neto);}
 if(includeAll)for(const r of records)if(!by.has(r.pdv))by.set(r.pdv,{pdv:r.pdv,group:groupFor(r.pdv),count:0,pending:0,net:0});
 return [...by.values()].map(a=>{const recs=records.filter(r=>r.pdv===a.pdv),p=aggregate(recs),partial=fullCounts&&a.count!==(fullCounts.get(a.pdv)||0),net=cents(a.net);return {...a,...p,billingCount:a.count,penaltyCount:p.count,net,partial:!!partial,netFinal:partial||a.pending?null:net-p.final,periods:[...new Set(recs.map(r=>r.period))].join(', '),penaltyOnly:a.count===0&&recs.length>0};}).sort((a,b)=>a.pdv.localeCompare(b.pdv));}
const counts=details=>{const m=new Map();for(const d of details||[]){const p=normPDV(d.pdv);m.set(p,(m.get(p)||0)+1);}return m;};
function sheets(book,snap,details,fullCounts,groupFor,addSheet,{penOnly=false}={}){
 if(!snap?.periodos?.length)return;
 const records=snap.registros,financial=financialRows(details,records,fullCounts,groupFor,true);
 const add=(name,rows,widths)=>{if(rows.length>1048576)throw Error('La hoja '+name+' supera el límite de Excel. Reduce el alcance.');return addSheet(book,name,rows,widths);};
 if(!penOnly){const headers=['AGRUPACION','PDV','GUIAS FACTURACION','FILAS PENALIDAD','PERIODOS PENALIDAD','NETO FACTURACION S/','PENALIDAD INICIAL S/','BASE AJUSTADA S/','EXONERADO S/','PENALIDAD FINAL S/','NETO A LIQUIDAR S/','ESTADO'];const rows=financial.map(r=>[r.group,r.pdv,r.billingCount,r.penaltyCount,r.periods,sol(r.net),sol(r.original),sol(r.base),sol(r.exempt),sol(r.final),r.netFinal==null?null:sol(r.netFinal),r.partial?'FACTURACION PARCIAL · sin neto a liquidar':r.pending?'SIN CALCULO':r.penaltyOnly?'SOLO PENALIDADES':'COMPLETO']);const sum=k=>financial.reduce((n,r)=>n+r[k],0);rows.push(['TOTAL FILTRADO','',sum('billingCount'),sum('penaltyCount'),snap.periodos.join(', '),sol(sum('net')),sol(sum('original')),sol(sum('base')),sol(sum('exempt')),sol(sum('final')),financial.some(r=>r.netFinal==null)?null:sol(sum('netFinal')),'']);add('LIQUIDACION_PDV',[headers,...rows]);}
 const h=['PERIODO PENALIDAD','PDV','ESTADO','FILAS PENALIDAD','GUIAS UNICAS','PENALIDAD INICIAL S/','BASE AJUSTADA S/','EXONERADO S/','PENALIDAD FINAL S/'];const a=aggregate(records);add('PENALIDADES_RESUMEN',[h,...records.map(r=>[r.period,r.pdv,r.status,r.count,r.uniqueGuides??null,sol(r.original),sol(r.base),sol(r.exempt),sol(r.final)]),['TOTAL FILTRADO','','',a.count,null,sol(a.original),sol(a.base),sol(a.exempt),sol(a.final)]]);
 add('PENALIDADES_MOTIVOS',[['PERIODO PENALIDAD','PDV','PENALIDAD','MOTIVO','GUIAS UNICAS','FILAS PENALIDAD','MONTO INICIAL S/','BASE AJUSTADA S/','EXONERADO S/','MONTO FINAL S/'],...records.flatMap(r=>r.groups.map(g=>[r.period,r.pdv,g.type,g.reason,g.guides,g.count,sol(g.original),sol(g.base),sol(g.exempt),sol(g.final)])),['TOTAL FILTRADO','','','',null,a.count,sol(a.original),sol(a.base),sol(a.exempt),sol(a.final)]]);
 for(const p of snap.periodos){const name=penOnly&&snap.periodos.length===1?'Detalle de guías':'PEN_GUIAS_'+p;const data=[P().detailHeaders,...records.filter(r=>r.period===p).flatMap(r=>r.rows)];const ws=add(name,data,P().detailWidths);for(let i=2;i<=data.length;i++){for(const j of [4,8,10])if(typeof ws.getRow(i).getCell(j).value==='number')ws.getRow(i).getCell(j).numFmt='0.##"%"';for(const j of [5,7,9])if(typeof ws.getRow(i).getCell(j).value==='number')ws.getRow(i).getCell(j).numFmt='"S/" #,##0.00';}}
 add('PENALIDADES_CONTROL',[['CONCEPTO','VALOR'],['Facturación',snap.periodo],['Penalidades',snap.periodos.join(', ')],['Estado',snap.cerrado_en?'CONGELADO':'DINÁMICO'],['Consulta',snap.cerrado_en||snap.consultado_en],['Alcance','Todos los registros reales de los PDV exportados, por periodo vinculado; no por distrito ni búsqueda de guía.'],['Conciliación','El detalle original conserva importes por guía. El resumen incluye ajuste manual de base, tope de saldo a cero y diferencias de redondeo.'],['Retención','Se conserva en detalle original. No se resta de nuevo del saldo, igual que Penalidades.'],['Guías','Guías únicas por motivo; una guía puede tener varias penalidades. No sumar únicos entre motivos.']],[30,85]);
}
root.FacturacionPenalidades={control,load,materialize,snapshot,scoped,aggregate,recordsFor,buildRecord,financialRows,counts,sheets,signature};
if(typeof module==='object'&&module.exports)module.exports=root.FacturacionPenalidades;
})(typeof window!=='undefined'?window:globalThis);
