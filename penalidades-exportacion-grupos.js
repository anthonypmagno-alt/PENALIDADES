/*
 * PENALIDADES · EXPORTACION MASIVA POR AGRUPACION v3.2
 * Complemento de SOLO LECTURA. No crea tablas, no escribe en Supabase.
 * Obtiene liquidaciones/grupos desde penalidades_obtener_resumen y
 * detalle completo (paginado) desde penalidades_obtener_items.
 * Datos y permisos: sesión Supabase Auth del portal de Penalidades.
 */
(function (root) {
  'use strict';
  const IDS={box:'penalidadesGrupoExcelBox', group:'penalidadesGrupoExcelGrupo', period:'penalidadesGrupoExcelPeriodo', button:'penalidadesGrupoExcelBoton', status:'penalidadesGrupoExcelEstado',info:'penalidadesGrupoExcelInfo',pdv:'penalidadesGrupoZipPDV',marked:'penalidadesMarcadasZipPDV',all:'penalidadesMarcarGrupos',none:'penalidadesQuitarGrupos',refresh:'penalidadesGrupoExcelActualizar'};
  const PAGE_SIZE=500;
  const CURRENCY='"S/" #,##0.00;[Red]("S/" #,##0.00)';
  const clean=v=>String(v==null?'':v).replace(/\s+/g,' ').trim();
  const norm=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
  const filename=v=>norm(v).replace(/[^A-Z0-9_-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,65)||'GRUPO';
  const roundCents=n=>Math.round((Number(n)||0)*100);
  const moneyNum=cents=>cents/100;
  const fmt=n=>Number(n||0).toLocaleString('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2});
  const choose=(...candidates)=>candidates.find(v=>v!==undefined&&v!==null&&v!=='');
  function getRecordGroupId(r){return clean(choose(r?.groupId,r?.group_id,r?.grupo_id));}
  function getRecordPeriod(r){return clean(choose(r?.period,r?.periodo));}
  function getRecordPdv(r){return clean(choose(r?.pdv,r?.pdv_key));}
  function getGroupId(g){return clean(choose(g?.id,g?.group_id));}
  function getGroupName(g){return clean(choose(g?.name,g?.nombre));}
  function getRecordId(r){return clean(choose(r?.id,r?.recordKey,r?.record_key));}
  function getItemPenalty(item){return clean(choose(item?.penalty,item?.penalizacion))||'Sin tipo';}
  function getItemReason(item){return clean(choose(item?.reason,item?.motivo_decision))||'Sin motivo de decisión';}
  function getItemCost(item){const n=Number(choose(item?.cost,item?.costo,0));if(!Number.isFinite(n))throw new Error('Importe no numérico en una penalidad. No se generó un Excel incompleto.');return n;}
  function getItemPercent(item){const n=Number(item?.exemptionPercent??item?.porcentaje_exoneracion??(item?.exonerated?100:0));return Number.isFinite(n)?Math.min(100,Math.max(0,n)):0;}
  function getItemGuide(item){return clean(choose(item?.tracking,item?.guia,item?.numero_guia));}
  function selectRecords(state,groupId,period=''){
    const groups=Array.isArray(state?.groups)?state.groups:[];
    const records=Array.isArray(state?.records)?state.records:[];
    const validGroupIds=new Set(groups.map(getGroupId));
    if(groupId!=='__SIN_GRUPO__'&&!validGroupIds.has(groupId))throw new Error('La agrupación seleccionada ya no existe. Actualiza la lista.');
    const selected=records.filter(r=>{
      const id=getRecordGroupId(r);
      return (groupId==='__SIN_GRUPO__'?(!id||!validGroupIds.has(id)):id===groupId)&&(!period||getRecordPeriod(r)===period);
    });
    const ids=new Set();
    for(const r of selected){const id=getRecordId(r);if(!id)throw new Error('Hay una liquidación sin ID. No se puede verificar la descarga completa.');if(ids.has(id))throw new Error('La lista contiene liquidaciones duplicadas. No se generó el Excel.');ids.add(id);}
    return selected.sort((a,b)=>getRecordPeriod(a).localeCompare(getRecordPeriod(b))||getRecordPdv(a).localeCompare(getRecordPdv(b),'es'));
  }
  function createAccumulator(){return {records:[],guideDetail:[],missingRetention:0,detail:[],consolidated:new Map(),recordSummaries:[],rowCount:0,initCents:0,finalCents:0};}
  function appliedCost(item,record,rates={}){
    const cost=getItemCost(item),penalty=norm(getItemPenalty(item));
    if(!penalty.includes('EXCEDE')||!penalty.includes('SLA'))return cost;
    const key=cost>=0&&cost<=999999999999.99?(Math.round(cost*100)/100).toFixed(2):'0.00';
    const rate=rates[item.period??getRecordPeriod(record)]?.[String(item.pdv??getRecordPdv(record)).trim().toUpperCase()]?.[key];
    return rate==null||!Number.isFinite(rate)||rate<0||rate>999999999999.99?cost:Number(rate.toFixed(9));
  }
  // Mismo esquema que downloadExcel() del Detalle de penalidades.
  const detailHeaders=['GUIA','PENALIDAD','PDV','PORCENTAJE DE EXONERACION','MONTO FINAL (S/)','MOTIVO DE DECISION','MONTO INICIAL APLICADO (S/)','RETENCIÓN PARA MEJORA (%)','RETENCIÓN PARA MEJORA (S/)','% SUGERIDO CATÁLOGO','OBSERVACIÓN EXONERACIÓN','USUARIO CATÁLOGO','FECHA REGISTRO CATÁLOGO'];
  const detailWidths=[22,44,20,27,20,40,32,27,26,23,55,26,28];
  function retentionPct(item){
    const value=item.retentionPercent??item.retencion_mejora_porcentaje??0,n=Number(value);
    return Number.isFinite(n)?Math.round(Math.max(0,Math.min(100,n))*100)/100:0;
  }
  function guideRow(item,record,groupName,cost){
    const pct=getItemPercent(item),final=cost-cost*pct/100,ret=retentionPct(item);
    const m=item.catalogDecision;const meta=m&&m.motivo===(item.reason??item.motivo_decision??'')&&Number(m.aplicado)===pct?[Number(m.sugerido),m.observacion||'',m.usuario||'',m.registrado_en||'']:['','','',''];return [item.tracking??item.guia??item.numero_guia??'',String(item.penalty??item.penalizacion??'').trim()||'Sin tipo de penalización',item.pdv??getRecordPdv(record),pct,final,item.reason??item.motivo_decision??'',cost,ret,final*ret/100,...meta];
  }
  function addRecord(acc,record,items,groupName,rates={},includeGuides=false){
    const byReason=new Map(),guideIds=new Set(),seenItems=new Set();
    for(const item of items){
      if(!item||typeof item!=='object')throw new Error('El detalle contiene una fila no válida.');
      const itemId=clean(item.id);
      if(itemId){if(seenItems.has(itemId))throw new Error('Una penalidad se repitió al paginar '+getRecordPdv(record)+'. Reintenta cuando termine la sincronización.');seenItems.add(itemId);}
      const guide=getItemGuide(item);if(guide)guideIds.add(guide);
      const penalty=getItemPenalty(item),reason=getItemReason(item),key=norm(penalty)+'\u0000'+norm(reason),cost=appliedCost(item,record,rates),final=cost-cost*getItemPercent(item)/100;
      if(includeGuides){acc.guideDetail.push(guideRow(item,record,groupName,cost));if(item.retentionPercent==null&&item.retencion_mejora_porcentaje==null)acc.missingRetention++;}
      if(!byReason.has(key))byReason.set(key,{penalty,reason,cost:0,final:0,rows:0});
      const entry=byReason.get(key);entry.cost+=cost;entry.final+=final;entry.rows++;
    }
    let totalIni=0,totalFin=0;
    for(const entry of byReason.values()){
      // Redondeo igual que el resumen mostrado: una vez por combinación
      // penalidad/motivo de cada liquidación (no por guía individual).
      const ini=roundCents(entry.cost),fin=roundCents(entry.final);totalIni+=ini;totalFin+=fin;
      const detailRow={group:groupName,period:getRecordPeriod(record),pdv:getRecordPdv(record),penalty:entry.penalty,reason:entry.reason,initCents:ini,finalCents:fin,rows:entry.rows};
      acc.detail.push(detailRow);
      const key=norm(entry.penalty)+'\u0000'+norm(entry.reason);
      if(!acc.consolidated.has(key))acc.consolidated.set(key,{penalty:entry.penalty,reason:entry.reason,initCents:0,finalCents:0,rows:0});
      const combined=acc.consolidated.get(key);combined.initCents+=ini;combined.finalCents+=fin;combined.rows+=entry.rows;
    }
    acc.rowCount+=items.length;acc.initCents+=totalIni;acc.finalCents+=totalFin;
    acc.recordSummaries.push({group:groupName,period:getRecordPeriod(record),pdv:getRecordPdv(record),status:clean(choose(record.status,record.estado,'Pendiente')),rows:items.length,uniqueGuides:guideIds.size,initCents:totalIni,finalCents:totalFin});
    acc.records.push(getRecordId(record));
  }
  function workbookData(acc,groupName,period=''){
    const sorted=[...acc.consolidated.values()].sort((a,b)=>a.penalty.localeCompare(b.penalty,'es')||a.reason.localeCompare(b.reason,'es'));
    const consolidated=[['PENALIDAD','MOTIVO DE DECISIÓN','PENALIDAD INICIAL APLICADA (S/)','PENALIDAD FINAL (S/)'],...sorted.map(r=>[r.penalty,r.reason,moneyNum(r.initCents),moneyNum(r.finalCents)])];
    const consolidatedTotalIndex=consolidated.length;
    consolidated.push(['TOTAL GENERAL','',moneyNum(acc.initCents),moneyNum(acc.finalCents)]);
    const detail=[['GRUPO','PERIODO','PDV','PENALIDAD','MOTIVO DE DECISIÓN','PENALIDAD INICIAL (S/)','PENALIDAD FINAL (S/)','FILAS'],...acc.detail.sort((a,b)=>a.period.localeCompare(b.period)||a.pdv.localeCompare(b.pdv,'es')||a.penalty.localeCompare(b.penalty,'es')||a.reason.localeCompare(b.reason,'es')).map(r=>[r.group,r.period,r.pdv,r.penalty,r.reason,moneyNum(r.initCents),moneyNum(r.finalCents),r.rows])];
    const detailTotalIndex=detail.length;
    detail.push(['TOTAL GENERAL','','','','',moneyNum(acc.initCents),moneyNum(acc.finalCents),acc.rowCount]);
    const summary=[['GRUPO','PERIODO','PDV','ESTADO','FILAS DE PENALIDAD','GUÍAS ÚNICAS','PENALIDAD INICIAL (S/)','PENALIDAD FINAL (S/)'],...acc.recordSummaries.map(r=>[r.group,r.period,r.pdv,r.status,r.rows,r.uniqueGuides,moneyNum(r.initCents),moneyNum(r.finalCents)])];
    const summaryTotalIndex=summary.length;
    summary.push(['TOTAL GENERAL','','','',acc.rowCount,'—',moneyNum(acc.initCents),moneyNum(acc.finalCents)]);
    const control=[['CONTROL DE EXPORTACIÓN','VALOR'],['Agrupación',groupName],['Periodo',period||'Todos los periodos'],['Liquidaciones exportadas',acc.records.length],['Filas de penalidad',acc.rowCount],['Penalidad inicial (S/)',moneyNum(acc.initCents)],['Penalidad final (S/)',moneyNum(acc.finalCents)],['Origen','Supabase · estado confirmado al descargar'],['Criterio','Todas las penalidades de las liquidaciones del grupo/periodo, sin aplicar filtros del detalle individual'],['Notas','Una misma guía puede tener más de una penalidad. No se deduplican penalidades por guía.'],['Totales','Suma de importes mostrados a 2 decimales por penalidad/motivo de cada liquidación.']];
    return [{name:'RESUMEN_TABULAR',values:consolidated,totalIndex:consolidatedTotalIndex,currency:[2,3],widths:[48,62,30,27]},{name:'POR_LIQUIDACION',values:detail,totalIndex:detailTotalIndex,currency:[5,6],widths:[25,16,18,45,55,25,25,12]},{name:'RESUMEN_PDV',values:summary,totalIndex:summaryTotalIndex,currency:[6,7],widths:[25,16,18,20,20,17,27,27]},{name:'CONTROL',values:control,totalIndex:-1,currency:[],widths:[48,98]}];
  }
  function style(cell,r,c,sheet){
    if(!cell)return;
    const header=r===0,total=r===sheet.totalIndex;
    const bg=header?'235986':total?'DCE8F3':r%2?'FFFFFF':'F5F8FB';
    cell.s={font:{name:'Aptos',sz:10,bold:header||total,color:{rgb:header?'FFFFFF':'243A50'}},fill:{patternType:'solid',fgColor:{rgb:bg}},alignment:{vertical:'center',horizontal:sheet.currency.includes(c)?'right':'left',wrapText:header},border:{bottom:{style:'thin',color:{rgb:'CCD7E2'}}}};
    if(r>0&&sheet.currency.includes(c)&&cell.t==='n')cell.z=CURRENCY;
  }
  function createWorkbook(XLSX,acc,groupName,period){
    if(!XLSX?.utils?.aoa_to_sheet||!XLSX?.utils?.book_new)throw new Error('Falta la biblioteca XLSX en Penalidades.');
    const wb=XLSX.utils.book_new();
    for(const tab of workbookData(acc,groupName,period)){
      const ws=XLSX.utils.aoa_to_sheet(tab.values);
      ws['!cols']=tab.widths.map(wch=>({wch}));
      ws['!rows']=tab.values.map((_,i)=>({hpt:i===0?34:i===tab.totalIndex?26:21}));
      if(tab.name!=='CONTROL'&&tab.values.length>2)ws['!autofilter']={ref:'A1:'+XLSX.utils.encode_cell({r:tab.totalIndex-1,c:tab.values[0].length-1})};
      for(let r=0;r<tab.values.length;r++)for(let c=0;c<tab.values[r].length;c++)style(ws[XLSX.utils.encode_cell({r,c})],r,c,tab);
      XLSX.utils.book_append_sheet(wb,ws,tab.name);
    }
    wb.Props={Title:'Penalidades - resumen masivo tabular por agrupacion',Subject:'Penalidad y motivo por liquidación y agrupación',Author:'Penalidades'};
    return wb;
  }
  async function getClient(){
    // Reutiliza exclusivamente la sesión del mismo portal; jamás usa service_role.
    let client;
    try{if(typeof exoSupabaseClient!=='undefined'&&exoSupabaseClient)client=exoSupabaseClient;}catch(_e){}
    if(!client){
      const cfg=root.V16_CONFIG;if(!root.supabase?.createClient||!cfg?.url||!cfg?.key)throw new Error('Abre Penalidades después de iniciar sesión en Revisión de Guías.');
      client=root.__penalidadesGrupoExcelClient||(root.__penalidadesGrupoExcelClient=root.supabase.createClient(cfg.url,cfg.key,{auth:{storageKey:'v16-replica-auth',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}}));
    }
    const {data,error}=await client.auth.getSession();if(error||!data?.session)throw new Error('Tu sesión caducó. Inicia sesión nuevamente en el portal.');
    return client;
  }
  async function rpc(client,name,params){const {data,error}=await client.rpc(name,params||{});if(error)throw new Error(name+': '+(error.message||String(error)));return data;}
  async function loadState(client){
    const state=await rpc(client,'penalidades_obtener_resumen');
    if(!state||!Array.isArray(state.records)||!Array.isArray(state.groups))throw new Error('El resumen Supabase no incluye grupos y liquidaciones en el formato esperado. No se generará una exportación parcial.');
    return state;
  }
  async function fetchAndAggregate(client,acc,record,groupName,update,rates={},includeGuides=false){
    let offset=0,items=[],page=0;
    while(true){
      let data=await rpc(client,'penalidades_obtener_items',{p_record_key:getRecordId(record),p_offset:offset,p_limit:PAGE_SIZE});
      if(typeof data==='string')data=JSON.parse(data);
      if(!Array.isArray(data))data=['items','rows','data','result'].map(k=>data?.[k]).find(Array.isArray);
      if(!Array.isArray(data))throw new Error('Supabase no devolvió las penalidades como lista para '+getRecordPdv(record));
      if(includeGuides&&data.length&&root.PEN_CATALOG_AVAILABLE!==false){
        const meta=await client.rpc('pen_catalogo_info',{p_ids:data.map(x=>String(x.id))});
        if(meta.error){if(['PGRST202','42883'].includes(meta.error.code))root.PEN_CATALOG_AVAILABLE=false;else throw Error('No se pudo leer la auditoría del catálogo: '+meta.error.message);}
        else{root.PEN_CATALOG_AVAILABLE=true;const by=new Map((meta.data||[]).map(x=>[String(x.guia_id),x]));for(const item of data)item.catalogDecision=by.get(String(item.id))||null;}
      }
      items.push(...data);page++;
      if(data.length<PAGE_SIZE)break;
      offset+=PAGE_SIZE;
      if(page>=1000)throw new Error('Se alcanzó un límite preventivo de paginación. No se descargó un archivo parcial.');
      update?.(`Leyendo ${getRecordPdv(record)}: ${items.length.toLocaleString('es-PE')} penalidades…`);
    }
    const expected=record.summary?.count;
    if(expected!=null&&expected!==''&&Number.isFinite(Number(expected))&&Number(expected)!==items.length)throw Error(`Detalle incompleto o actualizado durante la descarga: ${getRecordPdv(record)} ${getRecordPeriod(record)} (esperado ${expected}, leído ${items.length}). Actualiza y reintenta.`);
    addRecord(acc,record,items,groupName,rates,includeGuides);
  }
  async function collectGroup(client,groupId,period,update){
    const state=await loadState(client);
    const groupName=groupId==='__SIN_GRUPO__'?'Sin grupo':getGroupName((state.groups||[]).find(g=>getGroupId(g)===groupId));
    if(!groupName)throw new Error('No se identificó el nombre del grupo.');
    const records=selectRecords(state,groupId,period);
    if(!records.length)throw new Error('La agrupación no contiene liquidaciones para ese periodo.');
    const acc=createAccumulator();
    // Evita una explosión de consultas concurrentes y recoge errores antes de exportar.
    let next=0,done=0;
    async function worker(){
      while(next<records.length){
        const record=records[next++];
        await fetchAndAggregate(client,acc,record,groupName,update);
        done++;update?.(`${done} de ${records.length} liquidaciones leídas · ${acc.rowCount.toLocaleString('es-PE')} penalidades`);
      }
    }
    await Promise.all(Array.from({length:Math.min(3,records.length)},()=>worker()));
    if(acc.records.length!==records.length)throw new Error('No se completaron todas las liquidaciones; se canceló la exportación.');
    return {acc,groupName,period,recordCount:records.length};
  }
  function message(doc,textValue,isError=false){
    const el=doc.getElementById(IDS.status);
    if(el){el.textContent=textValue;el.style.color=isError?'#a42820':'#35617d';}
  }
  // Las descargas son de solo lectura y usan exclusivamente registros guardados.
  const ui={state:null,busy:false,loaded:false};
  const isSimulation=r=>r?.isSimulation===true||r?.is_simulation===true||r?.isSimulation===1||r?.isSimulation==='true'||r?.isSimulation==='1';
  function groupKey(state,record){const id=getRecordGroupId(record);return state.groups.some(g=>getGroupId(g)===id)?id:'__SIN_GRUPO__';}
  function groupLabel(state,id){return id==='__SIN_GRUPO__'?'Sin grupo':getGroupName(state.groups.find(g=>getGroupId(g)===id))||'Sin grupo';}
  function selectedGroups(doc){return [...doc.getElementById(IDS.group).querySelectorAll('input:checked')].map(el=>el.value);}
  function markedSelection(){const selection=root.penalidadesSeleccionExportacion?.();return selection?.ready&&Array.isArray(selection.ids)?selection.ids.map(clean).filter(Boolean):[];}
  function selectMarked(state,ids){
    const unique=[...new Set(ids)],byId=new Map();
    for(const record of state.records){const id=getRecordId(record);if(!id||byId.has(id))throw Error('El resumen contiene identificadores ausentes o duplicados.');byId.set(id,record);}
    if(unique.some(id=>!byId.has(id)))throw Error('Hay liquidaciones seleccionadas que aún no están guardadas o ya no existen en Supabase. Guarda o actualiza y vuelve a seleccionar.');
    return unique.map(id=>byId.get(id));
  }
  function planJobs(state,records,kind){
    const jobs=new Map(),seen=new Set();
    for(const r of records){
      const id=getRecordId(r);if(!id||seen.has(id))throw Error('La selección contiene liquidaciones sin ID o duplicadas.');seen.add(id);
      const gid=groupKey(state,r),label=kind==='group'?groupLabel(state,gid):getRecordPdv(r),sim=isSimulation(r);
      if(!label)throw Error('Hay una liquidación sin código PDV.');
      const key=JSON.stringify([kind==='group'?gid:label,sim]);
      if(!jobs.has(key))jobs.set(key,{label,simulation:sim,records:[]});
      jobs.get(key).records.push(r);
    }
    return [...jobs.values()].sort((a,b)=>a.label.localeCompare(b.label,'es')||Number(a.simulation)-Number(b.simulation));
  }
  function refreshControls(doc,resetPeriods=false){
    const ids=selectedGroups(doc),periods=doc.getElementById(IDS.period),info=doc.getElementById(IDS.info),marked=markedSelection();
    const subset=ui.state?ui.state.records.filter(r=>ids.includes(groupKey(ui.state,r))):[];
    if(resetPeriods){const previous=periods.value;const options=[...new Set(subset.map(getRecordPeriod).filter(Boolean))].sort().reverse();periods.replaceChildren(new Option('Todos los periodos',''),...options.map(p=>new Option(p,p)));if(options.includes(previous))periods.value=previous;}
    const n=subset.filter(r=>!periods.value||getRecordPeriod(r)===periods.value).length;
    info.textContent=`${ids.length} agrupación(es) · ${n} liquidación(es) en el periodo elegido · ${marked.length} liquidación(es) marcadas en la tabla (incluye marcas de otros filtros).`;
    doc.getElementById(IDS.button).disabled=ui.busy||!n;
    doc.getElementById(IDS.pdv).disabled=ui.busy||!n;
    doc.getElementById(IDS.marked).disabled=ui.busy||!marked.length;
    doc.getElementById(IDS.button).textContent=ids.length>1?'Descargar ZIP por grupos':'Descargar Excel del grupo';
    for(const id of [IDS.all,IDS.none,IDS.period,IDS.refresh])doc.getElementById(id).disabled=ui.busy;
    doc.getElementById(IDS.group).disabled=ui.busy;
  }
  async function renderGroups(doc){
    if(ui.busy)return;
    ui.busy=true;refreshControls(doc);
    try{
      const previous=new Set(selectedGroups(doc)),client=await getClient(),state=await loadState(client);
      const groups=state.groups.filter(g=>getGroupId(g)&&getGroupName(g)).sort((a,b)=>getGroupName(a).localeCompare(getGroupName(b),'es'));
      const entries=groups.map(g=>[getGroupId(g),getGroupName(g)]);
      if(state.records.some(r=>groupKey(state,r)==='__SIN_GRUPO__'))entries.push(['__SIN_GRUPO__','Sin grupo']);
      const field=doc.getElementById(IDS.group);field.replaceChildren();
      for(const [id,name] of entries){const label=doc.createElement('label'),check=doc.createElement('input');check.type='checkbox';check.value=id;check.checked=previous.has(id);label.append(check,doc.createTextNode(' '+name));label.style.cssText='display:flex;align-items:center;gap:5px;font-size:12px;padding:3px 2px;cursor:pointer';field.append(label);}
      if(!entries.length)field.textContent='No hay agrupaciones guardadas.';
      ui.state=state;ui.loaded=true;
    }finally{ui.busy=false;refreshControls(doc,true);}
  }
  async function collectRecords(client,state,job,update,includeGuides=false){
    const acc=createAccumulator();
    for(let i=0;i<job.records.length;i++){
      const record=job.records[i];update?.(`Liquidación ${i+1}/${job.records.length} · ${getRecordPdv(record)} · ${getRecordPeriod(record)}`);
      await fetchAndAggregate(client,acc,record,groupLabel(state,groupKey(state,record)),update,state.slaRates,includeGuides);
    }
    if(acc.records.length!==job.records.length)throw Error('No se completó la lectura de las liquidaciones.');
    if(includeGuides&&acc.guideDetail.length!==acc.rowCount)throw Error("La cantidad de filas del detalle no coincide con las penalidades leídas.");
    return acc;
  }
  async function createStyledBuffer(ExcelJS,acc,label,period,simulation,mode='group'){
    if(!ExcelJS?.Workbook)throw Error('No se cargó ExcelJS. Revisa la conexión y recarga Penalidades.');
    const wb=new ExcelJS.Workbook();wb.creator='Penalidades';
    const tabs=workbookData(acc,label,period);
    if(mode!=='group'){
      if(acc.guideDetail.length!==acc.rowCount)throw Error('No se dispone del detalle completo por guía.');
      const detailTab={name:'Detalle de guías',values:[detailHeaders,...acc.guideDetail],totalIndex:-1,currency:[4,6,8],percent:[3,7,9],widths:detailWidths};
      tabs.unshift(detailTab);
    }
    for(const tab of tabs){
      if(tab.values.length>1048576)throw Error('El detalle supera el límite de filas de Excel; descarga menos periodos.');
      if(tab.name==='CONTROL'){tab.values[1][0]=mode==='group'?'Agrupación':'PDV';tab.values[2][1]=[...new Set(acc.recordSummaries.map(r=>r.period))].sort().join(', ')||period||'Sin periodo';tab.values[8][1]='Todas las penalidades guardadas de las liquidaciones incluidas, sin aplicar filtros del detalle individual';}
      const ws=wb.addWorksheet(tab.name,{views:[{state:'frozen',ySplit:1}]});
      ws.columns=tab.widths.map(width=>({width}));
      for(let r=0;r<tab.values.length;r++){
        const row=ws.addRow(tab.values[r]);const header=r===0,total=r===tab.totalIndex;
        row.height=header?34:total?26:21;
        for(let c=0;c<tab.values[0].length;c++){
          const cell=row.getCell(c+1),money=!header&&(tab.currency.includes(c)||(tab.name==='CONTROL'&&c===1&&[5,6].includes(r)));
          cell.font={name:'Aptos',size:10,bold:header||total,color:{argb:header?'FFFFFFFF':'FF243A50'}};
          cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:header?'FF235986':total?'FFDCE8F3':r%2?'FFFFFFFF':'FFF5F8FB'}};
          const edge={style:'thin',color:{argb:'FFCCD7E2'}};cell.border={top:edge,bottom:edge,left:edge,right:edge};
          cell.alignment={vertical:'middle',horizontal:money||typeof cell.value==='number'?'right':'left',wrapText:header||tab.name==='CONTROL'};
          if(money&&typeof cell.value==='number')cell.numFmt=CURRENCY;
          if(!header&&tab.percent?.includes(c)&&typeof cell.value==='number')cell.numFmt='0.##"%"';
        }
      }
      if(tab.name!=='CONTROL'&&tab.values.length>1)ws.autoFilter={from:{row:1,column:1},to:{row:tab.totalIndex>=0?tab.totalIndex:tab.values.length,column:tab.values[0].length}};
      if(tab.name==='CONTROL'){if(mode!=='group'){ws.addRow(['Detalle de guías','Mismas columnas del Excel individual (9 originales + 4 de auditoría del catálogo). Todas las penalidades guardadas; sin filtros del detalle. Montos por fila sin redondeo intermedio. '+(acc.missingRetention?` ${acc.missingRetention} filas sin retención informada por el servidor: se usa 0, igual que en el Excel individual.`:'')+'']);ws.getRow(ws.rowCount).getCell(2).alignment={wrapText:true,vertical:'middle'};ws.getRow(ws.rowCount).height=48;}const row=ws.addRow(['Tipo de liquidación',simulation?'SIMULACIÓN · no afecta registros reales':'REAL']);for(let i=1;i<=2;i++){const cell=row.getCell(i);cell.font={name:'Aptos',bold:true,size:10};const edge={style:'thin',color:{argb:'FFCCD7E2'}};cell.border={top:edge,bottom:edge,left:edge,right:edge};}ws.getRow(9).height=34;ws.getRow(10).height=34;ws.getRow(11).height=34;}
    }
    return wb.xlsx.writeBuffer();
  }
  function saveBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
  async function loadRates(client){
    const {data,error}=await client.rpc('penalidades_obtener_multiplicadores_sla');
    if(error){if(['PGRST202','42883'].includes(error.code))return {};throw Error('No se pudieron consultar los montos SLA: '+error.message);}
    if(!Array.isArray(data))throw Error('Formato de montos SLA no reconocido.');
    const rates={};for(const row of data){const period=clean(row.periodo),pdv=clean(row.pdv).toUpperCase(),amount=Number(row.monto_subtipo),rate=row.multiplicador==null?null:Number(row.multiplicador);if(!period||!pdv||!Number.isFinite(amount)||rate==null||!Number.isFinite(rate)||rate<0)continue;((rates[period]??={})[pdv]??={})[amount.toFixed(2)]=rate;}
    return rates;
  }
  async function exportFromUI(doc,mode){
    if(ui.busy)return;
    const groupIds=selectedGroups(doc),period=doc.getElementById(IDS.period).value,marked=markedSelection();
    ui.busy=true;refreshControls(doc);
    try{
      if(!root.ExcelJS?.Workbook||!root.JSZip)throw Error('No se cargaron las bibliotecas ExcelJS y JSZip. Recarga la página.');
      message(doc,'Consultando las liquidaciones guardadas en Supabase…');
      const client=await getClient(),state=await loadState(client);
      state.slaRates=await loadRates(client);
      let records,empty=[];
      if(mode==='marked')records=selectMarked(state,marked);
      else{
        if(!groupIds.length)throw Error('Marca al menos una agrupación.');
        records=[];for(const id of groupIds){const subset=selectRecords(state,id,period);if(!subset.length)empty.push(groupLabel(state,id));records.push(...subset);}
      }
      if(!records.length)throw Error('No hay liquidaciones en el alcance seleccionado.');
      const jobs=planJobs(state,records,mode==='group'?'group':'pdv');
      if(jobs.length>250)throw Error('Selecciona hasta 250 archivos por descarga para evitar que el navegador se quede sin memoria.');
      const zipped=mode!=='group'||groupIds.length>1||jobs.length>1,zip=zipped?new root.JSZip():null,used=new Set();
      const scope=mode==='marked'?'SELECCION':period||'TODOS_LOS_PERIODOS';
      let single=null,total=0;
      for(let i=0;i<jobs.length;i++){
        const job=jobs[i],prefix=job.simulation?'SIMULACION_':'',base=`${prefix}PENALIDADES_${mode==='group'?'GRUPO':'PDV'}_${filename(job.label)}_${scope}`;
        let name=base+'.xlsx',n=2;while(used.has(name)){name=base+'_'+n+++'.xlsx';}used.add(name);
        const acc=await collectRecords(client,state,job,t=>message(doc,`Archivo ${i+1}/${jobs.length} · ${job.label} · ${t}`),mode!=='group');
        const buffer=await createStyledBuffer(root.ExcelJS,acc,job.label,mode==='marked'?'':period,job.simulation,mode);total+=acc.rowCount;
        if(zip)zip.file((job.simulation?'SIMULACIONES/':'')+name,buffer);else single={buffer,name};
      }
      if(zip){message(doc,'Comprimiendo archivos…');const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:4}});saveBlob(blob,`PENALIDADES_${mode==='group'?'GRUPOS':mode==='marked'?'PDV_SELECCIONADOS':'PDV_DE_GRUPOS'}_${scope}.zip`);}
      else saveBlob(new Blob([single.buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),single.name);
      message(doc,`${zip?'ZIP':'Excel'} generado: ${jobs.length} archivo(s) · ${records.length} liquidación(es) · ${total.toLocaleString('es-PE')} penalidades.${empty.length?' Sin liquidaciones en el periodo: '+empty.join(', ')+'.':''}`);
    }finally{ui.busy=false;refreshControls(doc);}
  }
  function mount(doc){
    if(doc.getElementById(IDS.box))return true;
    const panel=doc.querySelector('#recordsTable')?.closest('section.panel'),anchor=panel?.querySelector('.group-management');if(!panel||!anchor)return false;
    const box=doc.createElement('div');box.id=IDS.box;
    box.style.cssText='padding:12px 14px;margin:10px 0 14px;border:1px solid #ccd8e4;border-radius:9px;background:#f7fafd;display:flex;gap:10px 14px;flex-wrap:wrap;align-items:flex-start';
    box.innerHTML=`<div style="flex:1 1 240px;max-width:310px"><div style="font-size:12px;font-weight:700;margin-bottom:5px">Excel masivo por agrupación</div><div style="display:flex;gap:6px;margin-bottom:5px"><button class="btn soft" type="button" id="${IDS.all}">Marcar todas</button><button class="btn" type="button" id="${IDS.none}">Quitar marcas</button></div><fieldset id="${IDS.group}" aria-label="Seleccionar agrupaciones" style="margin:0;max-height:160px;overflow:auto;background:white;border:1px solid #ccd8e4;border-radius:6px;padding:5px 8px;min-width:0">Cargando agrupaciones…</fieldset></div>
      <div style="flex:1 1 170px;max-width:220px"><label for="${IDS.period}" style="display:block;font-size:12px;font-weight:700;margin-bottom:5px">Periodo de agrupaciones</label><select id="${IDS.period}" style="width:100%;min-height:36px"><option value="">Todos los periodos</option></select></div>
      <div style="flex:2 1 360px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding-top:16px"><button class="btn soft" type="button" id="${IDS.refresh}">Actualizar grupos</button><button class="btn primary" type="button" id="${IDS.button}" disabled>Descargar Excel del grupo</button><button class="btn primary" type="button" id="${IDS.pdv}" disabled>ZIP por PDV de grupos</button><button class="btn primary" type="button" id="${IDS.marked}" disabled>ZIP por PDV seleccionados</button></div>
      <div style="width:100%;font-size:12px;color:#47627e"><span id="${IDS.info}"></span><div style="margin-top:3px">ZIP por PDV seleccionados: usa las casillas de Registros guardados, incluso de otros filtros. El periodo de agrupaciones solo afecta a los dos botones de grupos. Los ZIP por PDV incluyen la hoja «Detalle de guías» con las mismas nueve columnas del Excel individual y una fila por penalidad guardada, exonerada o no; las simulaciones van separadas.</div><div id="${IDS.status}" role="status" aria-live="polite" style="margin-top:3px"></div></div>`;
    anchor.insertAdjacentElement('afterend',box);
    const group=doc.getElementById(IDS.group),periods=doc.getElementById(IDS.period);
    group.addEventListener('change',()=>refreshControls(doc,true));periods.addEventListener('change',()=>refreshControls(doc));
    for(const [id,checked] of [[IDS.all,true],[IDS.none,false]])doc.getElementById(id).onclick=()=>{group.querySelectorAll('input').forEach(x=>x.checked=checked);refreshControls(doc,true);};
    doc.addEventListener('penalidades:seleccion-registros',()=>refreshControls(doc));
    doc.getElementById(IDS.refresh).onclick=()=>renderGroups(doc).then(()=>message(doc,'Agrupaciones actualizadas.')).catch(e=>message(doc,e.message,true));
    for(const [id,mode] of [[IDS.button,'group'],[IDS.pdv,'pdv'],[IDS.marked,'marked']])doc.getElementById(id).onclick=()=>exportFromUI(doc,mode).catch(e=>message(doc,'No se descargó un archivo parcial: '+(e.message||String(e)),true));
    setTimeout(()=>renderGroups(doc).catch(e=>message(doc,e.message||String(e),true)),500);
    return true;
  }
  function install(doc){
    if(mount(doc))return;
    const observer=new MutationObserver(()=>{if(mount(doc))observer.disconnect()});
    observer.observe(doc.documentElement,{childList:true,subtree:true});
  }
  const api={selectRecords,createAccumulator,addRecord,workbookData,createWorkbook,collectGroup,install,roundCents,planJobs,selectMarked,createStyledBuffer,collectRecords,guideRow,detailHeaders,detailWidths,appliedCost,getItemPercent,loadRates,isSimulation};
  root.PenalidadesExcelAgrupaciones=api;
  if(typeof module==='object'&&module?.exports)module.exports=api;
  if(typeof document!=='undefined'&&!document.getElementById('factPenaltyPanel')){
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>install(document),{once:true});else install(document);
  }
})(typeof window!=='undefined'?window:globalThis);
