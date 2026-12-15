/* Facturación PDV V4.1 - Penalidades vinculadas; motor de facturación sin cambios. */
(()=>{'use strict';
const M=window.FacturacionMotor,Cloud=window.FacturacionCloud,Drafts=window.FacturacionBorradores,$=id=>document.getElementById(id),money=n=>n==null?'—':new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(n),fnum=(n,dp=2)=>n==null?'—':new Intl.NumberFormat('es-PE',{minimumFractionDigits:0,maximumFractionDigits:dp}).format(n),safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),csvSafe=v=>typeof v==='string'&&/^[=+@\-\t\r]/.test(v)?"'"+v:v;
let tariffDistricts=[],zoneRateDraft=new Map(),selectedTariffDistricts=new Set(),tariffPeriod=null,zoneSearchTimer=null,tariffImportDraft=null,tariffImportSaving=false;
const selectedTariffFacets={dept:new Set(),prov:new Set(),dist:new Set()};
const ZFACETS={dept:{label:'Departamentos',all:'Todos',search:'zSearchDept',list:'zOptionsDept',count:'zCountDept',summary:'zLabelDept'},prov:{label:'Provincias',all:'Todas',search:'zSearchProv',list:'zOptionsProv',count:'zCountProv',summary:'zLabelProv'},dist:{label:'Distritos',all:'Todos',search:'zSearchDist',list:'zOptionsDist',count:'zCountDist',summary:'zLabelDist'}};
function tariffFacetValue(r,facet){return facet==='dept'?r.dept:facet==='prov'?r.dept+'|'+r.prov:r.key;}

let pdvGroups=[],pdvGroupMembership=new Map(),selectedGroupPDVs=new Set(),collapsedGroups=new Set(),groupBusy=false;
let publishedList=[],publishedSummary=[],publishedCurrent=null,pubPage=0,pubCount=0,pubBusy=false;
let incidenciasReady=false,incidenciasError="",incidenceRequest=0;
let reviews=new Map(),fullRows=new Map(),sourceSignatures=new Map(),db=null,config=null,rows=[],referenceRows=[],sourceStats=null,result=null,view={details:[],summary:[],totals:null},sumPage=0,detPage=0,currentTimeKey=null,currentTariffPDV=null,selectedPDVs=new Set(),allPDVs=[],periods=[],currentSnapshot=null,filterTimer=null,simulationTimer=null,simulationHours=48,importing=false,dbReady=false,cloudDraftBusy=false,cloudMeta=null,selectedSummaryKeys=new Set(),bulkSaving=false;
const todayMonth=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;};
function notify(msg,error=false){const el=$('toast');el.hidden=false;el.textContent=window.FacturacionI18n?.translateMessage(msg)||msg;el.classList.toggle('error',error);clearTimeout(notify.timeout);notify.timeout=setTimeout(()=>el.hidden=true,4500)}
function setStatus(msg){$('importStatus').textContent=msg}
function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open('facturacion_pdv_v1',1);req.onupgradeneeded=()=>{const d=req.result;for(const name of ['dataset','kv','snapshots'])if(!d.objectStoreNames.contains(name))d.createObjectStore(name,{keyPath:'id'});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function put(store,obj){return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(obj);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});}
function get(store,id){return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readonly'),q=tx.objectStore(store).get(id);q.onsuccess=()=>resolve(q.result??null);q.onerror=()=>reject(q.error);});}
function getAll(store){return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readonly'),q=tx.objectStore(store).getAll();q.onsuccess=()=>resolve(q.result||[]);q.onerror=()=>reject(q.error);});}
function getKeys(store){return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readonly'),q=tx.objectStore(store).getAllKeys();q.onsuccess=()=>resolve(q.result||[]);q.onerror=()=>reject(q.error);});}
const LAST_PERIOD_PREFIX='facturacion_pdv_periodo_v23:',LAST_SIM_PREFIX='facturacion_pdv_sim_v23:';
function accountKey(prefix){const uid=Cloud.user()?.id;return uid?prefix+uid:null;}
function readSetting(prefix){try{const key=accountKey(prefix);return key?localStorage.getItem(key):null;}catch{return null;}}
function storeSetting(prefix,value){try{const key=accountKey(prefix);if(key)localStorage.setItem(key,String(value));}catch{/* Navegador puede bloquear storage; IndexedDB sigue siendo el borrador. */}}
function rememberWorkingState(){storeSetting(LAST_PERIOD_PREFIX,selectedPeriod());storeSetting(LAST_SIM_PREFIX,simulationHours);}
async function restoreWorkingState(){
 const last=readSetting(LAST_PERIOD_PREFIX),keys=(await getKeys('dataset')).filter(p=>/^\d{4}-(?:0[1-9]|1[0-2])$/.test(String(p))).sort().reverse();
 $('period').value=(last&&/^\d{4}-(?:0[1-9]|1[0-2])$/.test(last)?last:null)||keys[0]||todayMonth();
 const sim=M.num(readSetting(LAST_SIM_PREFIX));if(sim!==null&&sim>0){simulationHours=sim;$('simHours').value=String(sim);}
}
function syncStatus(message,error=false){const badge=$('syncBadge');if(!badge)return;badge.textContent=message;badge.classList.toggle('is-error',error);}
function draftStatus(message,error=false){const b=$('draftCloudStatus');if(!b)return;b.textContent=message;b.classList.toggle('is-error',error);}
function freezeDraftButtons(busy){for(const id of ['btnSaveCloudDraft','btnLoadCloudDraft']){const el=$(id);if(el)el.disabled=!!busy;}}
function safeDraftSource(src,period){
 if(!src||!Array.isArray(src.rows)||src.rows.length>500000)throw Error('Cantidad de guías inválida.');
 const clean=src.rows.map(r=>({guia:M.norm(r.guia),pdv:M.normalizePDV(r.pdv),dept:M.norm(r.dept),
   prov:M.norm(r.prov),dist:M.norm(r.dist),horas:M.num(r.horas),fecha:String(r.fecha||''),period,
   recepcionAt:r.recepcionAt||null,entregaAt:r.entregaAt||null}));
 if(clean.some(r=>!r.guia||!r.pdv||!r.dept||!r.prov||!r.dist||r.horas===null||r.horas<0))throw Error('Borrador contiene filas incompletas o inválidas.');
 return {id:period,rows:clean,stats:{...src.stats,valid:clean.length},headers:src.headers||[],
   file:src.file||'Borrador Supabase',uploadedAt:src.uploadedAt||'',remoteVersion:src.remoteVersion||0,sourceId:src.sourceId||('remote-'+Date.now())};
}
async function fetchDraftMeta(period){cloudMeta=await Drafts.meta(period);return cloudMeta;}
async function restoreCloudDraft({automatic=false}={}){
 if(!Cloud.admin()||cloudDraftBusy)return;
 const p=selectedPeriod();cloudDraftBusy=true;freezeDraftButtons(true);
 try{
  draftStatus('Consultando borrador de '+p+'…');
  const current=await Drafts.meta(p);cloudMeta=current;
  if(!current){draftStatus('No hay borrador guardado en Supabase para '+p);if(!automatic)notify('No existe borrador en Supabase para '+p,true);return;}
  const local=await get('dataset',p);
  if(local?.rows?.length){
    if(automatic){
      if((local.remoteVersion||0)<current.version)draftStatus('Hay una versión nueva en Supabase (v'+current.version+'). Pulsa Recuperar para reemplazar la copia local.',true);
      else draftStatus('Borrador sincronizado v'+current.version+' · '+current.filas+' guías');
      return;
    }
    if(!confirm('La recuperación reemplazará tu borrador LOCAL de '+p+' ('+local.rows.length+' guías) con la versión v'+current.version+' de Supabase. ¿Continuar?'))return;
  }
  draftStatus('Descargando versión '+current.version+'…');
  const src=await Drafts.download(current);if(selectedPeriod()!==p)throw Error('El periodo cambió durante la descarga. Repite la operación.');
  const clean=safeDraftSource(src,p);clean.remoteVersion=current.version;
  await put('dataset',clean);draftStatus('Borrador recuperado v'+current.version+' · '+clean.rows.length+' guías');
  notify('Borrador recuperado desde Supabase: '+clean.rows.length+' guías.');
  await loadPeriod({skipRemote:true});
 }catch(e){draftStatus('No se recuperó: '+e.message,true);notify('Recuperación Supabase: '+e.message,true);console.error(e);return false;}
 finally{cloudDraftBusy=false;freezeDraftButtons(false);}
}
async function saveCloudDraft({automatic=false,expectedOverride=null}={}){
 if(!Cloud.admin()||cloudDraftBusy)return false;
 const p=selectedPeriod(),src=await get('dataset',p);
 if(!src?.rows?.length){if(!automatic)notify('No hay guías para guardar en '+p,true);return;}
 cloudDraftBusy=true;freezeDraftButtons(true);
 try{
  draftStatus('Comprobando versión remota…');
  const server=await Drafts.meta(p);cloudMeta=server;
  const expected=expectedOverride??(src.remoteVersion||0);
  if(expectedOverride!==null&&(server?.version||0)!==expectedOverride)throw Error('El borrador remoto cambió durante la operación. La copia local se conserva; revisa Supabase antes de volver a guardar.');
  // No reemplazar silenciosamente un cambio remoto: bloqueo optimista.
  if(server&&expected&&server.version!==expected)throw Error('Otra persona guardó la versión v'+server.version+'; recupera el borrador o revisa las diferencias antes de guardar.');
  if(server&&!expected){
    if(automatic){draftStatus('Borrador remoto v'+server.version+' ya existe. Confirma manualmente el reemplazo para evitar sobrescribirlo.',true);return;}
    if(!confirm('Ya existe un borrador compartido v'+server.version+' de '+p+'. ¿Quieres REEMPLAZARLO con tu copia local?'))return;
  }
  draftStatus('Comprimiendo y subiendo '+src.rows.length+' guías a Supabase…');
  const saved=await Drafts.save(p,src,server?.version||0);
  const now=await get('dataset',p);
  if(now&&now.rows?.length===src.rows.length&&now.file===src.file&&now.uploadedAt===src.uploadedAt&&now.sourceId===src.sourceId){
    await put('dataset',{...now,remoteVersion:saved.version,remotePath:saved.objeto});
  }else{draftStatus('Se guardó la versión anterior, pero el borrador local cambió durante la subida. Vuelve a guardar.',true);return false;}
  draftStatus('Guardado en Supabase · v'+saved.version+' · '+saved.filas+' guías');
  syncStatus('Borrador de '+p+' guardado en Supabase v'+saved.version);
  notify('Borrador guardado en Supabase ('+saved.filas+' guías).');
  // Limpieza selectiva de la versión anterior para ahorrar espacio, después del commit.
  // NO borrar si existe la mínima duda de que ahora es el objeto vigente.
  if(server?.objeto&&server.objeto!==saved.objeto){
    try{const latest=await Drafts.meta(p);if(latest?.objeto===saved.objeto){
      await Cloud.create().storage.from('facturacion-borradores').remove([server.objeto]);
    }}catch(e){console.warn('Archivo de borrador anterior no eliminado',e);}
  }
  return true;
 }catch(e){draftStatus('No se guardó: '+e.message,true);syncStatus('Borrador local sin sincronizar',true);notify('Error borrador remoto: '+e.message,true);console.error(e);return false;}
 finally{cloudDraftBusy=false;freezeDraftButtons(false);}
}


function initialConfig(){return{rule:{rate:10,step:24,maxExcess:120},minGuides:10,times:{},tariffs:{}};}
async function saveConfig(){throw Error('Configuración compartida: usa guardar tiempos, tarifas o reglas en Supabase.');}
function selectedPeriod(){return $('period').value||todayMonth();}
function th(v){return v==null?'—':fnum(v,2)+' h'}
function renderExamples(){const rule=config.rule,base=72;const list=[72,80,96,120,192,192.1].map(t=>({t,...M.discount(t,base,rule)}));$('ruleExamples').innerHTML=list.map(o=>`<div class="rule-example"><strong class="${o.payPct===0?'bad':o.payPct===100?'ok':''}">${fnum(o.payPct)}%</strong>${fnum(o.t,1)} h</div>`).join('');}
async function updateAvailablePeriods(){
 periods=(await getKeys('dataset')).map(String).sort().reverse();
 const current=selectedPeriod(),previous=config?.refPeriod||current;
 const opts=[...new Set([current,previous,...periods])];
 $('refPeriod').innerHTML=opts.map(p=>`<option value="${safe(p)}">${safe(p)}${p===current?' · periodo actual':''}${p===previous&&p!==current?' · referencia guardada':''}</option>`).join('');
 $('refPeriod').value=opts.includes(previous)?previous:current;
}
let periodLoading=0;
async function loadPeriod(options={}){
 periodLoading++; $('period').disabled=true;
 try{return await loadPeriodInternal(options);}finally{periodLoading--;if(!periodLoading&&!importing)$('period').disabled=false;}
}
async function loadPeriodInternal({skipRemote=false}={}){
 if(!Cloud.profile())return;
 const p=selectedPeriod();
 ++incidenceRequest;incidenciasReady=false;incidenciasError='Consulta pendiente';$('btnRefreshIncidents').disabled=false;renderIncidenceSummary();renderCloseStatus();
 syncStatus('Cargando configuración de '+p+' desde Supabase…');
 $('period').dataset.periodLoaded=p;
 config={...initialConfig(),...await Cloud.loadConfig(p)};
 config.rule={...initialConfig().rule,...(config.rule||{})};
 config.times=config.times||{};config.tariffs=config.tariffs||{};
 config.incidents=[];
 reviews=new Map((await Cloud.loadReviews(p)).map(x=>[x.clave,x]));
 selectedSummaryKeys.clear();selectedGroupPDVs.clear();
 $('rate').value=config.rule.rate;$('step').value=config.rule.step;
 $('maxExcess').value=config.rule.maxExcess;$('minGuides').value=config.minGuides;
 renderExamples();
 let src=await get('dataset',p);
 if(!skipRemote&&!cloudDraftBusy){
   try{const remote=await Drafts.meta(p);cloudMeta=remote;
     if(remote){
       if(!src?.rows?.length){
         draftStatus('Recuperando automáticamente v'+remote.version+' desde Supabase…');
         const data=await Drafts.download(remote);
         if(selectedPeriod()!==p)return;
         src=safeDraftSource(data,p);src.remoteVersion=remote.version;await put('dataset',src);
         draftStatus('Borrador remoto v'+remote.version+' recuperado · '+remote.filas+' guías');
       } else if(src.remoteVersion===remote.version){
         draftStatus('Borrador sincronizado v'+remote.version+' · '+remote.filas+' guías');
       } else if(!src.remoteVersion||src.remoteVersion<remote.version){
         draftStatus('Existe un borrador remoto v'+remote.version+' diferente del local. Usa Recuperar o Guardar con confirmación.',true);
       }else{draftStatus('Borrador local más reciente: revisa la sincronización.',true);}
     }else draftStatus(src?.rows?.length?'Borrador solo local; guarda en Supabase.':'Aún no existe borrador remoto.');
   }catch(e){draftStatus('No se pudo consultar el borrador remoto: '+e.message,true);}
 }
 rows=src?.rows||[];sourceStats=src?.stats||null;
 selectedPDVs.clear();
 for(const id of ['fDept','fProv','fDist','fSearch','fEstado',...summaryFilterIds])$(id).value='';
 $('pdvGroupFilter').value='';
 await updateAvailablePeriods();await calculate();
 setStatus(src?`Borrador local: ${src.file||'archivo'} · ${src.uploadedAt||''}`:`Sin archivo local para ${p}. Importa un Excel de guías.`);
 $('srcBadge').textContent=src?`${fnum(rows.length,0)} guías · ${src.stats?.duplicates||0} duplicadas omitidas · ${src.stats?.high||0} >720 h`:'Sin registros';
 rememberWorkingState();syncStatus('Configuración de '+p+' recuperada de Supabase');
 void refreshApprovedIncidents();
 void loadPenaltyPanel();
}
async function chooseReferenceRows(){
 const rp=$('refPeriod').value||selectedPeriod();if(rp===selectedPeriod())return rows;
 const src=await get('dataset',rp);
 if(!src?.rows?.length)throw Error('Falta importar localmente el periodo de referencia '+rp+' para calcular el ranking de tiempos. No se utilizará silenciosamente otro periodo.');
 return src.rows;
}
async function refreshApprovedIncidents(){
  if(!Cloud.admin()||!config)return;
  const request=++incidenceRequest,target=config,period=selectedPeriod();
  const current=()=>request===incidenceRequest&&target===config&&selectedPeriod()===period&&Cloud.admin();
  incidenciasReady=false;incidenciasError='Sincronizando en segundo plano; importes provisionales';renderIncidenceSummary();renderCloseStatus();
  const button=$('btnRefreshIncidents');if(button)button.disabled=true;
  try{
    const events=await Cloud.loadApprovedIncidents();if(!current())return;
    target.incidents=events;const calculated=await calculate();if(!current())return;if(!calculated)throw Error('No se pudieron recalcular los importes con los eventos aprobados.');
    incidenciasReady=true;incidenciasError='';renderIncidenceSummary();renderCloseStatus();
  }catch(e){if(!current())return;incidenciasReady=false;incidenciasError=e.message;
    renderIncidenceSummary();renderCloseStatus();notify('Calendario no disponible: '+e.message+' · Reintenta. Cierre y exportación bloqueados.',true);
  }finally{if(request===incidenceRequest&&button)button.disabled=false;}
}

async function importIncidenceDates(file){
 if(!Cloud.admin()||!file)return;
 const period=selectedPeriod(),src=await get('dataset',period);
 if(!src?.rows?.length){notify('Primero importa un Excel de guías en el periodo.',true);return;}
 if(!window.XLSX)throw Error('No se pudo cargar XLSX');
 const workbook=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
 const sheet=workbook.Sheets[workbook.SheetNames[0]];const matrix=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true});
 if(!matrix.length)throw Error('Archivo de fechas vacío');
 const canonical=v=>M.norm(v).replace(/[^A-Z0-9]/g,'');const header=matrix[0].map(canonical);
 const lookup=alts=>alts.map(a=>header.indexOf(a)).find(i=>i>=0)??-1;
 const iGuia=lookup(['GUIA','NUMERODEGUIA','WAYBILLNO','NROGUIA']);
 const iRec=lookup(['FECHAHORARECEPCION','RECEPCIONPDV','HORADELLEGADAALPDV','HORADERECEPCION']);
 const iEnt=lookup(['FECHAHORAENTREGA','HORADEENTREGA','FECHAHORAFIRMA']);
 if([iGuia,iRec,iEnt].some(x=>x<0))throw Error('El Excel debe tener GUIA, FECHA_HORA_RECEPCION y FECHA_HORA_ENTREGA.');
 const byGuide=new Map(),duplicates=new Set();let errors=0;
 for(const row of matrix.slice(1)){
   const key=M.norm(row[iGuia]);if(!key)continue;
   const reception=window.IncidenciasCore.limaMoment(row[iRec]),delivery=window.IncidenciasCore.limaMoment(row[iEnt]);
   if(!reception||!delivery||Date.parse(delivery)<=Date.parse(reception)){errors++;continue;}
   if(byGuide.has(key))duplicates.add(key);else byGuide.set(key,{recepcionAt:reception,entregaAt:delivery});
 }
 for(const key of duplicates)byGuide.delete(key);
 const matched=src.rows.filter(r=>byGuide.has(r.guia)).length;
 if(!matched){notify('No hay guías coincidentes con fechas válidas. Revisa el formato.',true);return;}
 if(!confirm(`Se actualizarán las fechas verificadas de ${matched} guías de ${period}. ${errors} filas inválidas y ${duplicates.size} duplicadas se omitirán. ¿Continuar?`))return;
 const updated=src.rows.map(r=>byGuide.has(r.guia)?{...r,...byGuide.get(r.guia)}:r);
 await put('dataset',{...src,rows:updated,sourceId:crypto.randomUUID()});
 await loadPeriod({skipRemote:true});
 notify('Fechas vinculadas: '+matched+' guías. Guarda el borrador en Supabase para compartirlas.');
 // Guardado automático protegido por version de borrador compartido.
 await saveCloudDraft({automatic:true});
}
async function calculate(){
 const target=config,source=rows,period=selectedPeriod();
 if(!rows.length){result=null;view={details:[],summary:[],totals:null};allPDVs=[];fullRows.clear();sourceSignatures.clear();renderAll();return true;}
 try{const ref=await chooseReferenceRows();if(target!==config||source!==rows||period!==selectedPeriod())return false;referenceRows=ref;result=M.run(rows,{period,...config},referenceRows);fullRows=new Map(result.summary.map(x=>[x.key,x]));indexSourceSignatures();allPDVs=[...new Set(result.summary.map(x=>x.pdv))].sort();renderPDVFilter();populateGeoOptions();populateSummaryOptions();applyFilters();return true;}catch(e){result=null;view={details:[],summary:[],totals:null};renderAll();setStatus(e.message);notify('Error calculando resultados: '+e.message,true);console.error(e);return false;}
}
function searchNorm(v){return String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();}
function filterPDVOptions(){
 const input=$('pdvSearch');if(!input)return;
 const q=searchNorm(input.value),choices=$('pdvChecks'),options=[...choices.querySelectorAll('label[data-pdv-option]')];let visible=0;
 for(const label of options){const matched=!q||searchNorm(label.dataset.pdvOption).includes(q);label.hidden=!matched;if(matched)visible++;}
 $('pdvSearchCount').textContent=q?`${visible} de ${options.length} PDV`:`${options.length} PDV disponibles`;
}
function renderPDVFilter(){
 selectedPDVs=new Set([...selectedPDVs].filter(p=>allPDVs.includes(p)));
 const zone=$('pdvChecks');zone.innerHTML=`<label class="pdv-option"><input type="checkbox" data-pdv-all ${selectedPDVs.size===0?'checked':''}> Todos los PDV</label>`+allPDVs.map(p=>`<label class="pdv-option" data-pdv-option="${safe(p)}"><input type="checkbox" data-pdv="${safe(p)}" ${selectedPDVs.has(p)?'checked':''}> ${safe(p)}</label>`).join('');
 $('pdvLabel').textContent=selectedPDVs.size?`${selectedPDVs.size} PDV seleccionados`:'Todos los PDV';filterPDVOptions();
}
// Buscador de listas que no cambia el valor del filtro hasta elegir una opción.
// Se construye sobre el SELECT existente: siguen funcionando todos los listeners originales.
function installFilterSearches(){
 const ids=['fDept','fProv','fDist','fMuestra','fMejorPDV','fOK','fUmbral','fTiempo','fTarifa','fObs','fEstado','pubSettlement','pubPDV'];
 let opened=null;
 function close(){if(opened){opened.wrapper.classList.remove('search-open');opened.button.setAttribute('aria-expanded','false');opened.menu.hidden=true;opened=null;}}
 for(const id of ids){
  const sel=$(id);if(!sel||sel.closest('.filter-search-wrap'))continue;
  const label=sel.closest('label.field');if(!label)continue;
  const wrapper=document.createElement('div');wrapper.className='filter-search-wrap';label.before(wrapper);wrapper.appendChild(label);
  const button=document.createElement('button');button.type='button';button.className='filter-search-toggle';button.textContent='⌕';button.title='Buscar opción en '+(label.querySelector('span')?.textContent||id);button.setAttribute('aria-label',button.title);button.setAttribute('aria-expanded','false');wrapper.appendChild(button);
  const menu=document.createElement('div');menu.className='filter-search-menu';menu.hidden=true;
  const search=document.createElement('input');search.type='search';search.className='filter-search-input';search.autocomplete='off';search.placeholder='Escribe para buscar…';search.setAttribute('aria-label','Buscar opción de '+id);menu.appendChild(search);
  const items=document.createElement('div');items.className='filter-search-results';items.setAttribute('role','listbox');menu.appendChild(items);wrapper.appendChild(menu);
  function draw(){
   const q=searchNorm(search.value),opts=Array.from(sel.options).filter(o=>!o.disabled),matched=opts.filter(o=>!q||searchNorm(o.textContent).includes(q)||searchNorm(o.value).includes(q));
   items.replaceChildren();const limit=100;
   for(const option of matched.slice(0,limit)){
    const item=document.createElement('button');item.type='button';item.className='filter-search-result';item.setAttribute('role','option');item.setAttribute('aria-selected',String(sel.value===option.value));item.textContent=option.textContent||option.value;
    item.addEventListener('click',()=>{sel.value=option.value;sel.dispatchEvent(new Event('change',{bubbles:true}));close();sel.focus();});items.appendChild(item);
   }
   if(!matched.length||matched.length>limit){const hint=document.createElement('p');hint.className='filter-search-note';hint.textContent=!matched.length?'Sin coincidencias.':`Mostrando ${limit} de ${matched.length}. Escribe para afinar.`;items.appendChild(hint);}
  }
  button.addEventListener('click',e=>{e.preventDefault();if(opened?.wrapper===wrapper){close();return;}close();opened={wrapper,button,menu};wrapper.classList.add('search-open');button.setAttribute('aria-expanded','true');menu.hidden=false;search.value='';draw();search.focus();});
  search.addEventListener('input',draw);
  search.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();button.focus();}if(e.key==='Enter'){const first=items.querySelector('.filter-search-result');if(first){e.preventDefault();first.click();}}});
 }
 document.addEventListener('pointerdown',e=>{if(opened&&!opened.wrapper.contains(e.target))close();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')close();});
}

function populateGeoOptions(){const s=result?.summary||[];const oldD=$('fDept').value,oldP=$('fProv').value,oldZ=$('fDist').value;
 for(const [id,key,fn] of [['fDept','dept',()=>true],['fProv','prov',x=>!$('fDept').value||x.dept===$('fDept').value],['fDist','dist',x=>(!$('fDept').value||x.dept===$('fDept').value)&&(!$('fProv').value||x.prov===$('fProv').value)]]){const el=$(id),old={fDept:oldD,fProv:oldP,fDist:oldZ}[id],items=[...new Set(s.filter(fn).map(x=>x[key]))].sort();el.innerHTML=`<option value="">${id==='fProv'?'Todas':'Todos'}</option>`+items.map(x=>`<option value="${safe(x)}">${safe(x)}</option>`).join('');if(items.includes(old))el.value=old;}}
const summaryFilterIds=['fMuestra','fMejorPDV','fOK','fUmbral','fTiempo','fTarifa','fObs'];
// Firma estable por guia y tiempo: no depende del orden del Excel ni de cuando se importó.
// Así, un OK aparece en otro navegador que importó exactamente los mismos datos.
function hashRow(row){let h=2166136261;const v=String(row.guia)+'|'+String(row.horas)+'|'+String(row.fecha||'');for(let i=0;i<v.length;i++){h^=v.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
function indexSourceSignatures(){
 const states=new Map();for(const r of rows){const k=M.localKey(selectedPeriod(),r.dept,r.prov,r.dist,r.pdv),h=hashRow(r),v=states.get(k)||{sum:0,xor:0};v.sum=(v.sum+h)>>>0;v.xor=(v.xor^h)>>>0;states.set(k,v);}
 sourceSignatures=new Map([...states].map(([k,v])=>[k,v.sum.toString(16)+'-'+v.xor.toString(16)]));
}

function stableStringify(v){
 if(Array.isArray(v))return '['+v.map(stableStringify).join(',')+']';
 if(v!==null&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stableStringify(v[k])).join(',')+'}';
 return JSON.stringify(v===undefined?null:v);
}
function reviewFingerprint(g){
 const row=fullRows.get(g.key)||g;
 const round=v=>v==null?null:Math.round(v*1000000)/1000000;
 return stableStringify([selectedPeriod(),sourceSignatures.get(row.key)||'',row.key,row.count,round(row.promedio),row.bestPDV,
 round(row.bestHours),round(row.establecido),row.umbralEst,row.tariffOrigin,config.refPeriod,config.rule,
 config.tariffs[row.pdv]||null,config.times[row.key]||null]);
}
function approvalFor(g){
 const r=reviews.get(g.key);return r?.aprobado_ok===true && r.huella===reviewFingerprint(g)?r:null;
}
function filterPresence(value,selector){return !selector||(selector==='CON'?!!value:!value);}
function summaryMatches(g){
 if(!g)return false;
 const sample=$('fMuestra').value,ok=$('fOK').value,threshold=$('fUmbral').value,best=$('fMejorPDV').value;
 if(!filterPresence(!!g.bestPDV,sample))return false;
 if(best==='SIN'&&g.bestPDV)return false;
 if(best&&best!=='SIN'&&best!==g.bestPDV)return false;
 if(!filterPresence(!!approvalFor(g),ok))return false;
 if(threshold==='SIN' && g.umbralEst!=null)return false;
 if(threshold && threshold!=='SIN' && String(g.umbralEst)!==threshold)return false;
 if(!filterPresence(g.establecido!=null,$('fTiempo').value))return false;
 if(!filterPresence(g.tariffOrigin!=='SIN_TARIFA',$('fTarifa').value))return false;
 if(!filterPresence(!!String(g.observaciones||'').trim(),$('fObs').value))return false;
 return true;
}
function populateSummaryOptions(){
 $('muestraMinLabel').textContent=`Muestra mínima (${config.minGuides||10} guías)`;
 const best=$('fMejorPDV'),oldBest=best.value;
 const opts=[...new Set((result?.summary||[]).map(g=>g.bestPDV).filter(Boolean))].sort();
 best.innerHTML='<option value="">Todos</option><option value="SIN">Sin mejor PDV</option>'+opts.map(p=>`<option value="${safe(p)}">${safe(p)}</option>`).join('');
 if(oldBest==='SIN'||opts.includes(oldBest))best.value=oldBest;
 const el=$('fUmbral'),old=el.value;
 const values=[...new Set((result?.summary||[]).map(g=>g.umbralEst).filter(x=>x!=null))].sort((a,b)=>a-b);
 el.innerHTML='<option value="">Todos los umbrales</option><option value="SIN">Sin umbral</option>'+values.map(h=>`<option value="${safe(h)}">${safe(h)} h</option>`).join('');
 if(old==='SIN'||values.some(v=>String(v)===old))el.value=old;
}
async function toggleReview(key,approved,checkbox){
 const g=fullRows.get(key);if(!g)return;
 const previous=approvalFor(g);
 if(approved&&(g.umbralEst==null||g.tariffOrigin==='SIN_TARIFA')){
  checkbox.checked=false;notify('No se puede aprobar una fila sin umbral establecido o sin tarifa.',true);return;
 }
 checkbox.disabled=true;
 try{
  const saved=await Cloud.saveReview(selectedPeriod(),g,approved,approved?reviewFingerprint(g):'');
  reviews.set(key,saved);
  applyFilters();notify(approved?'OK registrado en Supabase.':'OK retirado.');
 }catch(e){checkbox.checked=!!previous;checkbox.disabled=false;notify('No se guardó el OK: '+e.message,true);}
}
function filteredDetailRows(){if(!result)return[];const d=$('fDept').value,p=$('fProv').value,z=$('fDist').value,s=M.norm($('fSearch').value),e=$('fEstado').value,selectedGroup=$('pdvGroupFilter').value;
 const enabledGroups=new Set(result.summary.filter(summaryMatches).map(g=>g.key));
 return result.details.filter(r=>(!d||r.dept===d)&&(!p||r.prov===p)&&(!z||r.dist===z)&&(!selectedPDVs.size||selectedPDVs.has(r.pdv))&&(!selectedGroup||(selectedGroup==='__SIN_GRUPO__'?!pdvGroupMembership.has(r.pdv):pdvGroupMembership.get(r.pdv)===selectedGroup))&&(!s||r.guia.includes(s)||r.pdv.includes(s)||r.dist.includes(s))&&(!e||(e==='CERO POR EXCESO'?r.ceroMax:r.estado===e))&&enabledGroups.has(M.localKey(selectedPeriod(),r.dept,r.prov,r.dist,r.pdv)));
}
// Diferencia exclusivamente por el umbral establecido, sin incidencias.
// Si el histórico no conserva la comparación original, no inventar un importe.
function thresholdDifference(r,sim){
 if(r.neto==null||sim==null||r.netoSinIncidencia==null||r.incidenciaCompensacion==null)return null;
 return M.money(Number(r.netoSinIncidencia)-sim);
}
function sumComparison(a,b){return a==null||b==null?null:M.money(a+b);}
function newIncidenceComparison(){return {incidenciaGuias:0,incidenciaSinFechas:0,netoSinIncidencia:0,incidenciaCompensacion:0,incUnknownCount:0,incUnknownMoney:0};}
function addIncidenceComparison(a,r){
 if(r.incidenciaHoras==null)a.incUnknownCount++;else if(Number(r.incidenciaHoras)>0)a.incidenciaGuias++;
 if(r.incidenciaEstado==='SIN_FECHAS')a.incidenciaSinFechas++;
 if(r.neto!=null){
  if(r.netoSinIncidencia==null||r.incidenciaCompensacion==null){a.incUnknownMoney++;return;}
  a.netoSinIncidencia=M.money(a.netoSinIncidencia+Number(r.netoSinIncidencia));
  a.incidenciaCompensacion=M.money(a.incidenciaCompensacion+Number(r.incidenciaCompensacion));
 }
}
// Consolidar comparaciones sin perder las marcas de datos históricos desconocidos.
function mergeIncidenceComparison(target,source){
 if(!source||source.incUnknownCount==null||source.incUnknownMoney==null){target.incUnknownCount++;target.incUnknownMoney++;return;}
 for(const k of ['incidenciaGuias','incidenciaSinFechas','incUnknownCount','incUnknownMoney'])target[k]+=source[k];
 for(const k of ['netoSinIncidencia','incidenciaCompensacion'])target[k]=M.money(target[k]+source[k]);
}
function incidenceValues(a){return a?[a.incUnknownCount?null:a.incidenciaGuias,a.incUnknownMoney?null:a.netoSinIncidencia,a.incUnknownMoney?null:a.incidenciaCompensacion]:[null,null,null];}
function incidenceCells(a){const [count,base,comp]=incidenceValues(a);return `<td>${fnum(count,0)}</td><td class="inc-money">${money(base)}</td><td class="inc-money ${differenceClass(comp)}">${formatDifference(comp)}</td>`;}
// Exportar la comparación de las mismas guías, incluso en cierres históricos y ZIP.
function exportIncidenceKey(r){return JSON.stringify([r.dept,r.prov,r.dist,r.pdv]);}
function exportIncidenceData(details){const groups=new Map(),total=newIncidenceComparison();for(const r of details){const k=exportIncidenceKey(r);let a=groups.get(k);if(!a){a=newIncidenceComparison();groups.set(k,a);}addIncidenceComparison(a,r);addIncidenceComparison(total,r);}return {groups,total};}
function accumulate(filtered){const groups=new Map(),look=new Map((result?.summary||[]).map(g=>[g.key,g]));const tot={guias:0,bruto:0,descuentos:0,simNet:0,diffNet:0,neto:0,calculadas:0,pendientes:0,fuera:0,cero:0,...newIncidenceComparison()};
 for(const r of filtered){const k=M.localKey(selectedPeriod(),r.dept,r.prov,r.dist,r.pdv);let g=groups.get(k);if(!g){const source=look.get(k);if(!source)continue;g={...source,count:0,timeSum:0,promedio:0,gross:0,discount:0,simNet:0,diffNet:0,net:0,billable:0,excluded:0,breached:0,zero:0,...newIncidenceComparison()};groups.set(k,g);}g.count++;g.timeSum+=r.horas;tot.guias++;addIncidenceComparison(g,r);addIncidenceComparison(tot,r);
  if(r.neto!=null){const simulated=M.simulatedNet(r,simulationHours,config.rule),difference=thresholdDifference(r,simulated);
   g.simNet=sumComparison(g.simNet,simulated);tot.simNet=sumComparison(tot.simNet,simulated);
   g.diffNet=sumComparison(g.diffNet,difference);tot.diffNet=sumComparison(tot.diffNet,difference);
   g.gross=M.money(g.gross+r.tarifa);g.discount=M.money(g.discount+r.descuento);g.net=M.money(g.net+r.neto);g.billable++;tot.bruto=M.money(tot.bruto+r.tarifa);tot.descuentos=M.money(tot.descuentos+r.descuento);tot.neto=M.money(tot.neto+r.neto);tot.calculadas++;if(r.exceso>0){tot.fuera++;g.breached++;}if(r.pagoPct===0){tot.cero++;g.zero++;}}else{g.excluded++;tot.pendientes++;}
 }
 const summary=[...groups.values()].map(g=>({...g,promedio:g.timeSum/g.count})).sort((a,b)=>a.dept.localeCompare(b.dept)||a.prov.localeCompare(b.prov)||a.dist.localeCompare(b.dist)||a.pdv.localeCompare(b.pdv));return {summary,tot};}
function applyFilters(){const det=filteredDetailRows(),data=accumulate(det);view={details:det,summary:data.summary,totals:data.tot};
 const permitted=new Set(data.summary.map(g=>g.key));for(const key of selectedSummaryKeys)if(!permitted.has(key))selectedSummaryKeys.delete(key);
 sumPage=0;detPage=0;renderAll();}
function refreshSimulation(){
 if(!view.details.length){renderSimulationInfo();return;}
 const data=accumulate(view.details);view.summary=data.summary;view.totals=data.tot;
 renderPDVSummary();renderSummary();renderDetail();renderSimulationInfo();
}
function renderSimulationInfo(){
 const label=fnum(simulationHours,2)+' h';
 $('colNetoSim').textContent='Neto simulación '+label+' sin incidencias';$('colDiferenciaSim').textContent='Diferencia vs '+label+' (sin incidencias)';
 $('colDetSim').textContent='Neto simulación '+label+' sin incidencias';$('colDetDiff').textContent='Diferencia vs '+label+' (sin incidencias)';
 const t=view.totals;
 $('simTotals').textContent=t&&t.guias?`Simulado ${label} sin incidencias: ${money(t.simNet)} · Beneficio por umbral: ${formatDifference(t.diffNet)}${t.pendientes?' · Solo guías con neto real':''}`:`Simulado ${label} sin incidencias: —`;
}
function formatDifference(n){return n==null?'—':(n>0?'+':'')+money(n);}
function differenceClass(n){return n>0?'diff-positive':n<0?'diff-negative':'diff-neutral';}
function renderAll(){renderPenaltyPanel();renderKPIs();renderIncidenceSummary();renderPDVSummary();renderSummary();renderDetail();renderSimulationInfo();renderTariffs();renderCloseStatus();}
function renderIncidenceSummary(){
 const el=$('incEventsStatus');if(!el)return;
 if(!incidenciasReady){el.textContent='IMPORTES PROVISIONALES · Calendario sin verificar: '+(incidenciasError||'Consulta pendiente');el.classList.add('is-error');return;}
 el.classList.remove('is-error');
 const t=result?.totals;
 el.textContent=(config?.incidents?.length||0)+' eventos aprobados · '+(t?.incidenciaGuias||0)+' guías afectadas · Compensación: '+money(t?.incidenciaCompensacion||0)+(t?.incidenciaSinFechas?' · '+t.incidenciaSinFechas+' guías sin fechas verificables':'');
}
function renderKPIs(){const t=view.totals;$('kGuias').textContent=t?fnum(t.guias,0):'—';$('kBruto').textContent=t?money(t.bruto):'—';$('kDescuento').textContent=t?money(t.descuentos):'—';$('kNeto').textContent=t?money(t.neto):'—';$('kPendientes').textContent=t?fnum(t.pendientes,0):'—';}
function pageSummaryRows(){return view.summary.slice(sumPage*40,(sumPage+1)*40);}
function updateSummarySelectionUI(){
 const page=pageSummaryRows(),pageKeys=page.map(g=>g.key),pageSelected=pageKeys.filter(k=>selectedSummaryKeys.has(k)).length;
 const head=$('summarySelectPage');head.disabled=!pageKeys.length;head.checked=!!pageKeys.length&&pageSelected===pageKeys.length;head.indeterminate=pageSelected>0&&pageSelected<pageKeys.length;
 $('summarySelectionCount').textContent=selectedSummaryKeys.size+' filas seleccionadas';
 $('btnBulkTime').textContent='Configurar selección ('+selectedSummaryKeys.size+')';$('btnBulkTime').disabled=!selectedSummaryKeys.size||bulkSaving;
 $('btnClearSummarySelection').disabled=!selectedSummaryKeys.size||bulkSaving;
 $('btnSelectSummaryPage').disabled=!pageKeys.length||bulkSaving;$('btnSelectSummaryFiltered').disabled=!view.summary.length||bulkSaving;
 for(const tr of $('summaryBody').querySelectorAll('[data-summary-row]')){
   const active=selectedSummaryKeys.has(tr.dataset.summaryRow);tr.classList.toggle('is-summary-selected',active);
   const box=tr.querySelector('[data-select-summary]');if(box)box.checked=active;
 }
}
// Agrupación a partir de las mismas filas del resumen filtrado. No sumamos promedio de promedios.
function summarizeByPDV(summary,overrideSim,getApproval=approvalFor,incidenceGroups=null){
 const groups=new Map();
 for(const g of summary){
  let x=groups.get(g.pdv);
  if(!x){x={pdv:g.pdv,districts:new Set(),guias:0,hours:0,ok:0,pending:0,bruto:0,descuentos:0,simNet:0,diffNet:0,neto:0,...newIncidenceComparison()};groups.set(g.pdv,x);}
  x.districts.add([g.dept,g.prov,g.dist].join('|'));
  mergeIncidenceComparison(x,incidenceGroups?incidenceGroups.get(exportIncidenceKey(g)):g);
  x.guias+=Number(g.count)||0;x.hours+=Number(g.timeSum??(g.promedio*g.count))||0;
  x.ok+=(getApproval(g)||g.revisionOk===true)?1:0;
  x.pending+=Number(g.excluded)||0;
  x.bruto=M.money(x.bruto+(Number(g.gross)||0));x.descuentos=M.money(x.descuentos+(Number(g.discount)||0));x.neto=M.money(x.neto+(Number(g.net)||0));
  const sim=overrideSim?(overrideSim.get(exportIncidenceKey(g))||{simNet:0,diffNet:0}):g;
  x.simNet=sumComparison(x.simNet,sim.simNet);x.diffNet=sumComparison(x.diffNet,sim.diffNet);
 }
 return [...groups.values()].map(x=>({...x,distritos:x.districts.size,promedio:x.guias?x.hours/x.guias:null})).sort((a,b)=>a.pdv.localeCompare(b.pdv));
}
// Agrupaciones globales: cada PDV pertenece como máximo a un grupo (constraint SQL).
function groupNameForPDV(pdv){const id=pdvGroupMembership.get(pdv);return pdvGroups.find(g=>g.id===id)?.nombre||'SIN GRUPO';}
function groupedPDVRows(list,membership=pdvGroupMembership,groups=pdvGroups){
 const map=new Map();
 for(const row of list){const id=membership.get(row.pdv)||'__SIN_GRUPO__',grupo=groups.find(x=>x.id===id),key=grupo?.id||'__SIN_GRUPO__';
  if(!map.has(key))map.set(key,{id:key,name:grupo?.nombre||'Sin agrupación',rows:[]});map.get(key).rows.push(row);}
 return [...map.values()].sort((a,b)=>a.id==='__SIN_GRUPO__'?1:b.id==='__SIN_GRUPO__'?-1:a.name.localeCompare(b.name,'es'));
}
function aggregatePDVRows(members){
 const out={distritos:0,guias:0,hours:0,ok:0,pending:0,bruto:0,descuentos:0,simNet:0,diffNet:0,neto:0,...newIncidenceComparison()};
 for(const x of members){out.distritos+=x.distritos;out.guias+=x.guias;out.hours+=x.hours;out.ok+=x.ok;out.pending+=x.pending;
  for(const k of ['bruto','descuentos','neto'])out[k]=M.money(out[k]+x[k]);
  for(const k of ['simNet','diffNet'])out[k]=sumComparison(out[k],x[k]);mergeIncidenceComparison(out,x);}
 out.promedio=out.guias?out.hours/out.guias:null;
 return out;
}
async function loadPDVGroups(){
 try{const data=await Cloud.loadPDVGroups();pdvGroups=data.groups||[];
  pdvGroupMembership=new Map((data.members||[]).map(row=>[row.pdv,row.grupo_id]));
  renderPDVGroupFilter();setGroupStatus(`${pdvGroups.length} agrupaciones disponibles. Los grupos se comparten entre administradores.`);
 }catch(e){pdvGroups=[];pdvGroupMembership.clear();renderPDVGroupFilter();
  setGroupStatus('No se pudieron cargar los grupos. Ejecuta 10_AGRUPACIONES_PDV.sql y recarga. '+e.message,true);}
}
function setGroupStatus(message,isError=false){const el=$('pdvGroupStatus');if(!el)return;el.textContent=message;el.classList.toggle('is-error',isError);}
function renderPDVGroupFilter(){
 const el=$('pdvGroupFilter'),current=el.value;
 el.innerHTML='<option value="">Todas las agrupaciones</option><option value="__SIN_GRUPO__">Sin agrupación</option>'+
  pdvGroups.map(g=>`<option value="${safe(g.id)}">${safe(g.nombre)}</option>`).join('');
 if(current==='__SIN_GRUPO__'||pdvGroups.some(g=>g.id===current))el.value=current;
 updatePDVGroupActions();
}
function extraGroupPDVs(){
 const text=$('pdvGroupExtra').value.trim();
 if(!text)return [];
 const values=[...new Set(text.split(/[;,\s]+/).map(x=>x.toUpperCase().trim()).filter(Boolean))];
 if(values.length>500||values.some(p=>!/^[A-Z0-9._-]{2,50}$/.test(p)))throw Error('La lista de PDV adicionales contiene códigos inválidos. Separa con comas.');
 return values;
}
function groupSelectionPDVs(){return [...new Set([...selectedGroupPDVs,...extraGroupPDVs()])].sort();}
function updatePDVGroupActions(){
 const list=[...new Set(view.summary.map(g=>g.pdv))],selected=list.filter(p=>selectedGroupPDVs.has(p)).length,
  all=list.length>0&&selected===list.length;
 const box=$('pdvGroupSelectAll');box.disabled=!list.length||groupBusy;box.checked=all;box.indeterminate=selected>0&&!all;
 let extra=[];try{extra=extraGroupPDVs();$('pdvGroupExtra').setCustomValidity('');}catch(e){$('pdvGroupExtra').setCustomValidity(e.message);}
 const selectedCount=new Set([...selectedGroupPDVs,...extra]).size;
 $('pdvGroupSave').disabled=!selectedCount||groupBusy||!$('pdvGroupExtra').checkValidity();
 $('pdvGroupSave').textContent=`Agrupar selección (${selectedCount})`;
 $('pdvGroupClearSelection').disabled=!selectedGroupPDVs.size||groupBusy;
 $('pdvGroupSelectFiltered').disabled=!list.length||groupBusy;
 const g=pdvGroups.find(x=>x.id===$('pdvGroupFilter').value);
 const possible=g&&[...selectedGroupPDVs].some(p=>pdvGroupMembership.get(p)===g.id);
 $('pdvGroupRemove').disabled=!possible||groupBusy;
 $('pdvGroupDelete').disabled=!g||groupBusy;
}
function memberPDVRowHTML(row){const checked=selectedGroupPDVs.has(row.pdv),gname=groupNameForPDV(row.pdv);
 return `<tr class="pdv-group-member" data-group-pdv-row="${safe(row.pdv)}"><td><input type="checkbox" data-group-pdv="${safe(row.pdv)}" ${checked?'checked':''} aria-label="Seleccionar PDV ${safe(row.pdv)}"></td><td><b>${safe(row.pdv)}</b><small class="pdv-group-caption">${gname==='SIN GRUPO'?'':safe(gname)}</small></td><td>${fnum(row.distritos,0)}</td><td>${fnum(row.guias,0)}</td><td>${th(row.promedio)}</td><td>${fnum(row.ok,0)}</td><td>${fnum(row.pending,0)}</td><td>${money(row.bruto)}</td><td>${money(row.descuentos)}</td><td class="simulated-amount">${money(row.simNet)}</td><td class="${differenceClass(row.diffNet)}">${formatDifference(row.diffNet)}</td>${incidenceCells(row)}<td class="amount">${money(row.neto)}</td><td><button type="button" class="btn-mini" data-pdv-drill="${safe(row.pdv)}">Ver distritos</button>${Cloud.admin()?` <button type="button" class="btn-mini rp-open" data-rp-pdv="${safe(row.pdv)}">Ver resumen</button>`:''}</td></tr>`;
}
function groupSummaryRowHTML(group){const a=aggregatePDVRows(group.rows),isCollapsed=collapsedGroups.has(group.id);
 return `<tr class="pdv-group-subtotal" data-group-id="${safe(group.id)}"><td><button class="pdv-group-collapse" type="button" data-group-toggle="${safe(group.id)}" aria-expanded="${!isCollapsed}" title="Mostrar u ocultar PDV">${isCollapsed?'▸':'▾'}</button></td><td><strong>${safe(group.name)}</strong><small>${fnum(group.rows.length,0)} PDV</small></td><td>${fnum(a.distritos,0)}</td><td>${fnum(a.guias,0)}</td><td>${th(a.promedio)}</td><td>${fnum(a.ok,0)}</td><td>${fnum(a.pending,0)}</td><td>${money(a.bruto)}</td><td>${money(a.descuentos)}</td><td>${money(a.simNet)}</td><td class="${differenceClass(a.diffNet)}">${formatDifference(a.diffNet)}</td>${incidenceCells(a)}<td class="amount">${money(a.neto)}</td><td>${group.id==='__SIN_GRUPO__'?'':`<button type="button" class="btn-mini" data-group-drill="${safe(group.id)}">Ver grupo</button>`}${Cloud.admin()&&group.id!=='__SIN_GRUPO__'?` <button type="button" class="btn-mini rp-open" data-rp-group="${safe(group.id)}">Ver resumen</button>`:''}</td></tr>`;
}
async function saveSelectedPDVGroup(){
 if(groupBusy||!Cloud.admin())return;
 let pdvs=[];try{pdvs=groupSelectionPDVs();}catch(e){return notify(e.message,true);}
 const name=$('pdvGroupName').value.trim();
 if(!name||name.length>80)return notify('Escribe un nombre de agrupación de hasta 80 caracteres.',true);
 if(!pdvs.length)return notify('Selecciona uno o más PDV en el resumen.',true);
 const moves=pdvs.filter(p=>pdvGroupMembership.has(p)&&groupNameForPDV(p).toLocaleLowerCase('es')!==name.toLocaleLowerCase('es'));
 if(moves.length&&!confirm(`Los siguientes PDV ya pertenecen a otra agrupación: ${moves.join(', ')}. ¿Quieres moverlos a «${name}»?`))return;
 groupBusy=true;updatePDVGroupActions();setGroupStatus(`Guardando ${pdvs.length} PDV en Supabase…`);
 try{await Cloud.managePDVGroup('guardar',name,pdvs);await loadPDVGroups();
  selectedGroupPDVs.clear();$('pdvGroupName').value=name;$('pdvGroupExtra').value='';
  const saved=pdvGroups.find(x=>x.nombre.toLocaleLowerCase('es')===name.toLocaleLowerCase('es'));
  if(saved)$('pdvGroupFilter').value=saved.id;
  applyFilters();setGroupStatus(`Agrupación «${name}» guardada en Supabase. ${pdvs.length} PDV procesados.`);
 }catch(e){setGroupStatus('No se guardó la agrupación: '+e.message,true);notify(e.message,true);}
 finally{groupBusy=false;updatePDVGroupActions();}
}
async function ungroupSelectedPDVs(){
 const g=pdvGroups.find(x=>x.id===$('pdvGroupFilter').value);
 if(!g||groupBusy)return;
 const pdvs=[...selectedGroupPDVs].filter(p=>pdvGroupMembership.get(p)===g.id);
 if(!pdvs.length)return notify('Selecciona PDV que pertenezcan a esta agrupación.',true);
 if(!confirm(`¿Quitar ${pdvs.length} PDV de «${g.nombre}»? No se borrarán las tarifas ni las guías.`))return;
 groupBusy=true;updatePDVGroupActions();
 try{await Cloud.managePDVGroup('quitar',g.nombre,pdvs);await loadPDVGroups();selectedGroupPDVs.clear();
  applyFilters();setGroupStatus(`${pdvs.length} PDV retirados de «${g.nombre}».`);
 }catch(e){setGroupStatus('No se pudieron desagrupar: '+e.message,true);notify(e.message,true);}
 finally{groupBusy=false;updatePDVGroupActions();}
}
async function deletePDVGroup(){
 const g=pdvGroups.find(x=>x.id===$('pdvGroupFilter').value);
 if(!g||groupBusy)return;
 if(!confirm(`¿Eliminar la agrupación «${g.nombre}» y liberar sus PDV? Las guías, tarifas y liquidaciones NO se eliminan.`))return;
 groupBusy=true;updatePDVGroupActions();
 try{await Cloud.managePDVGroup('eliminar',g.nombre,[]);$('pdvGroupFilter').value='';
  await loadPDVGroups();selectedGroupPDVs.clear();$('pdvGroupName').value='';$('pdvGroupExtra').value='';
  applyFilters();setGroupStatus(`Agrupación «${g.nombre}» eliminada.`);
 }catch(e){setGroupStatus('No se pudo eliminar la agrupación: '+e.message,true);notify(e.message,true);}
 finally{groupBusy=false;updatePDVGroupActions();}
}
function bindPDVGroupEvents(){
 $('pdvGroupFilter').addEventListener('change',()=>{const g=pdvGroups.find(x=>x.id===$('pdvGroupFilter').value);
  if(g)$('pdvGroupName').value=g.nombre;
  applyFilters();});
 $('pdvGroupName').addEventListener('input',updatePDVGroupActions);
 $('pdvGroupExtra').addEventListener('input',updatePDVGroupActions);
 $('pdvGroupSelectAll').addEventListener('change',e=>{const list=[...new Set(view.summary.map(g=>g.pdv))];
  for(const pdv of list)e.target.checked?selectedGroupPDVs.add(pdv):selectedGroupPDVs.delete(pdv);
  renderPDVSummary();});
 $('pdvSummaryBody').addEventListener('change',e=>{const check=e.target.closest('[data-group-pdv]');if(!check)return;
  if(check.checked)selectedGroupPDVs.add(check.dataset.groupPdv);else selectedGroupPDVs.delete(check.dataset.groupPdv);
  renderPDVSummary();});
 $('pdvGroupSelectFiltered').addEventListener('click',()=>{for(const g of view.summary)selectedGroupPDVs.add(g.pdv);renderPDVSummary();});
 $('pdvGroupClearSelection').addEventListener('click',()=>{selectedGroupPDVs.clear();renderPDVSummary();});
 $('pdvGroupSave').addEventListener('click',saveSelectedPDVGroup);
 $('pdvGroupRemove').addEventListener('click',ungroupSelectedPDVs);
 $('pdvGroupDelete').addEventListener('click',deletePDVGroup);
}

function renderPDVSummary(){
 const list=summarizeByPDV(view.summary),total=view.totals;
 const groups=groupedPDVRows(list);
 $('pdvSummaryCount').textContent=`${fnum(list.length,0)} PDV · ${fnum(total?.guias||0,0)} guías · ${groups.filter(g=>g.id!=='__SIN_GRUPO__').length} grupos`;
 const h=fnum(simulationHours,2)+' h';$('pdvSimHeading').textContent='Neto simulación '+h+' sin incidencias';$('pdvDiffHeading').textContent='Diferencia vs '+h+' (sin incidencias)';
 $('pdvSummaryBody').innerHTML=list.length?groups.map(g=>groupSummaryRowHTML(g)+(collapsedGroups.has(g.id)?'':g.rows.map(memberPDVRowHTML).join(''))).join(''):'<tr><td colspan="16" class="empty">Sin resultados para estos filtros.</td></tr>';
 const totalDistritos=list.reduce((a,g)=>a+g.distritos,0),totalOK=list.reduce((a,g)=>a+g.ok,0),totalHours=list.reduce((a,g)=>a+g.hours,0);
 $('pdvSummaryFoot').innerHTML=list.length?`<tr><td></td><td>TOTAL FILTRADO</td><td>${fnum(totalDistritos,0)}</td><td>${fnum(total.guias,0)}</td><td>${th(total.guias?totalHours/total.guias:null)}</td><td>${fnum(totalOK,0)}</td><td>${fnum(total.pendientes,0)}</td><td>${money(total.bruto)}</td><td>${money(total.descuentos)}</td><td class="simulated-amount">${money(total.simNet)}</td><td class="${differenceClass(total.diffNet)}">${formatDifference(total.diffNet)}</td>${incidenceCells(total)}<td class="amount">${money(total.neto)}</td><td></td></tr>`:'';
 updatePDVGroupActions();
}

function renderSummary(){const list=view.summary,per=40,n=Math.max(1,Math.ceil(list.length/per));sumPage=Math.min(sumPage,n-1);const okCount=list.reduce((n,g)=>n+(approvalFor(g)?1:0),0);$('summaryCount').textContent=`${fnum(list.length,0)} filas · ${fnum(view.details.length,0)} guías · ${okCount} con OK`;
 $('summaryBody').innerHTML=list.length?list.slice(sumPage*per,(sumPage+1)*per).map(g=>`<tr data-summary-row="${safe(g.key)}" class="${selectedSummaryKeys.has(g.key)?'is-summary-selected':''}"><td class="summary-select-cell"><input type="checkbox" data-select-summary="${safe(g.key)}" aria-label="Seleccionar ${safe(g.pdv)} ${safe(g.dist)}" ${selectedSummaryKeys.has(g.key)?'checked':''}></td><td>${safe(g.dept)}</td><td>${safe(g.prov)}</td><td>${safe(g.dist)}</td><td><b>${safe(g.pdv)}</b></td><td class="summary-approval ${approvalFor(g)?'ok-row':reviews.get(g.key)?.aprobado_ok?'stale-row':''}" title="${approvalFor(g)?'Aprobado por '+safe(approvalFor(g).aprobado_por)+' el '+safe(approvalFor(g).aprobado_en):reviews.get(g.key)?.aprobado_ok?'Se modificó información. Requiere nuevo OK.':'Sin OK'}"><input type="checkbox" aria-label="OK ${safe(g.pdv)} ${safe(g.dist)}" data-review="${safe(g.key)}" ${approvalFor(g)?'checked':''} ${g.umbralEst==null||g.tariffOrigin==='SIN_TARIFA'?'disabled':''}></td><td>${fnum(g.count,0)}</td><td>${th(g.promedio)}</td><td>${g.bestPDV?safe(g.bestPDV):'<span class="bad">Muestra insuficiente</span>'}</td><td>${th(g.bestHours)}</td><td>${th(g.umbral)}</td><td>${th(g.consolidacion)}</td><td>${th(g.retraslado)}</td><td>${th(g.adicional)}</td><td>${th(g.necesario)}</td><td>${th(g.establecido)}</td><td class="${g.umbralEst==null?'bad':'warn'}">${th(g.umbralEst)}</td><td>${safe(g.tariffOrigin)}</td><td>${money(g.gross)}</td><td>${money(g.discount)}</td><td class="simulated-amount">${money(g.simNet)}</td><td class="${differenceClass(g.diffNet)}">${formatDifference(g.diffNet)}</td>${incidenceCells(g)}<td class="amount">${money(g.net)}</td><td class="truncate" title="${safe(g.observaciones)}">${safe(g.observaciones)}</td><td><button class="btn-mini" data-time="${safe(g.key)}">Configurar</button></td></tr>`).join(''):`<tr><td colspan="28" class="empty">Sin registros para estos filtros.</td></tr>`;
 const t=view.totals;$('summaryFoot').innerHTML=t&&t.guias?`<tr><td colspan="6">TOTAL FILTRADO</td><td>${fnum(t.guias,0)}</td><td colspan="11"></td><td>${money(t.bruto)}</td><td>${money(t.descuentos)}</td><td class="simulated-amount">${money(t.simNet)}</td><td class="${differenceClass(t.diffNet)}">${formatDifference(t.diffNet)}</td>${incidenceCells(t)}<td>${money(t.neto)}</td><td colspan="2"></td></tr>`:'';$('sumPage').textContent=`Página ${sumPage+1} de ${n}`;$('sumPrev').disabled=sumPage<=0;$('sumNext').disabled=sumPage>=n-1;
 updateSummarySelectionUI();
}

function renderDetail(){const list=view.details,per=100,n=Math.max(1,Math.ceil(list.length/per));detPage=Math.min(detPage,n-1);
 $('detailBody').innerHTML=list.length?list.slice(detPage*per,(detPage+1)*per).map(r=>{const sim=M.simulatedNet(r,simulationHours,config.rule),diff=thresholdDifference(r,sim);return `<tr><td><b>${safe(r.guia)}</b></td><td>${safe(r.pdv)}</td><td>${safe(r.dept)}</td><td>${safe(r.prov)}</td><td>${safe(r.dist)}</td><td>${safe(r.fecha)}</td><td>${th(r.horas)}</td><td>${th(r.establecido)}</td><td class="${r.umbralEst==null?'bad':'warn'}">${th(r.umbralEst)}</td><td>${th(r.incidenciaHoras)}</td><td>${th(r.umbralAjustado)}</td><td>${th(r.exceso)}</td><td>${money(r.tarifa)}</td><td class="${r.reduccion>0?'bad':''}">${r.reduccion==null?'—':fnum(r.reduccion)+'%'}</td><td class="${r.pagoPct===0?'bad':'ok'}">${r.pagoPct==null?'—':fnum(r.pagoPct)+'%'}</td><td>${money(r.descuento)}</td><td class="simulated-amount">${money(sim)}</td><td class="${differenceClass(diff)}">${formatDifference(diff)}</td><td class="amount">${money(r.neto)}</td><td>${r.ceroMax?'<span class="bad">CERO POR EXCESO</span>':safe(r.estado)}</td></tr>`}).join(''):`<tr><td colspan="20" class="empty">Sin guías para estos filtros.</td></tr>`;
 $('detPage').textContent=`Página ${detPage+1} de ${n} · ${fnum(list.length,0)} registros`;$('detPrev').disabled=detPage<=0;$('detNext').disabled=detPage>=n-1;
}
function renderTariffs(){const list=[...new Set([...(result?.summary||[]).map(g=>g.pdv),...Object.keys(config.tariffs||{})])].sort();$('tariffBody').innerHTML=list.length?list.map(p=>{const t=config.tariffs[p]||{},zones=Object.keys(t.zones||{}).filter(k=>M.num(t.zones[k])!==null);return `<tr><td><b>${safe(p)}</b></td><td>${safe(t.mode||'NO DEFINIDA')}</td><td>${money(M.num(t.standard))}</td><td>${zones.length}</td><td><button class="btn-mini" data-tariff="${safe(p)}">Configurar</button></td></tr>`}).join(''):'<tr><td colspan="5" class="empty">No hay PDV cargados.</td></tr>';}
function renderCloseStatus(){if($('factPenFullExport'))$('factPenFullExport').disabled=penBusy||!penIsCurrent()||!penLoaded?.links.periodos.length||!incidenciasReady||!result;renderPenaltyPanel();const t=result?.totals||null;if(!t){$('closeTitle').textContent='Sin guías cargadas';$('closeMessage').textContent='Carga un archivo para comenzar.';$('btnClose').disabled=true;return;}
 $('closeTitle').textContent=`Periodo ${selectedPeriod()} · ${fnum(t.guias,0)} guías`;$('closeMessage').textContent=(sourceStats?.pdvConflicts>0)?`Existen ${sourceStats.pdvConflicts} guías con más de un PDV en el Excel. Corrige esos casos en el archivo original y vuelve a importar antes del cierre.`:t.pendientes?`${fnum(t.pendientes,0)} guías no tienen tarifa o tiempo base. Debes resolverlas antes de finalizar. El cierre usa TODAS las guías del periodo, no solo los filtros visibles.`:`Todas las ${fnum(t.calculadas,0)} guías tienen tarifa y tiempo base. Puedes congelar una versión final de esta liquidación.`;$('btnClose').disabled=t.pendientes>0||(sourceStats?.pdvConflicts||0)>0||importing||!incidenciasReady||t.incidenciaSinFechas>0;
 if(!incidenciasReady)$('closeMessage').textContent+=' Calendario no verificado: '+incidenciasError+'; cierre bloqueado.';
 if(penBusy||!penIsCurrent()||penLoaded.links.periodos.length&&!penLoaded.links.cerrado_en){$('btnClose').disabled=true;$('closeMessage').textContent+=' Verifica los vínculos de Penalidades y congélalos antes del cierre, si existen.';}
 if(t.incidenciaSinFechas)$('closeMessage').textContent+=' '+t.incidenciaSinFechas+' guías de PDV afectados requieren horas de recepción–entrega verificadas; cierre bloqueado.';
}
function openTime(k){const g=result?.summary.find(x=>x.key===k);if(!g)return;currentTimeKey=k;const t=config.times[k]||{};$('timeIdentity').textContent=`${g.pdv} · ${g.dept} / ${g.prov} / ${g.dist} · Mejor tiempo: ${th(g.bestHours)}`;
 for(const [id,prop] of [['tConsolidacion','consolidacion'],['tRetraslado','retraslado'],['tAdicional','adicional'],['tNecesario','necesario'],['tManual','manualBase']])$(id).value=t[prop]??'';$('tObs').value=t.observaciones||'';$('timeSaveStatus').textContent='';$('timeDialog').showModal();}
async function saveTime(){
 if(!Cloud.admin())throw Error('No autorizado.');
 const g=result?.summary.find(x=>x.key===currentTimeKey);if(!g)throw Error('No se encuentra el PDV/distrito.');
 const fields={consolidacion:$('tConsolidacion').value,retraslado:$('tRetraslado').value,
  adicional:$('tAdicional').value,necesario:$('tNecesario').value,manualBase:$('tManual').value};
 for(const [k,v] of Object.entries(fields))if(v!==''&&(!Number.isFinite(Number(v))||Number(v)<0))throw Error('Valor negativo o inválido en '+k);
 const value={...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v===''?null:Number(v)])),observaciones:$('tObs').value.trim()};
 await Cloud.saveTime(selectedPeriod(),g,value);
 reviews.delete(currentTimeKey);config.times[currentTimeKey]=value;await calculate();syncStatus('Tiempos guardados en Supabase · '+selectedPeriod());notify('Tiempos compartidos guardados en Supabase.');
}
const BULK_TIME_FIELDS=[
 ['consolidacion','bulkApplyConsolidacion','bulkConsolidacion'],
 ['retraslado','bulkApplyRetraslado','bulkRetraslado'],
 ['adicional','bulkApplyAdicional','bulkAdicional'],
 ['necesario','bulkApplyNecesario','bulkNecesario'],
 ['manualBase','bulkApplyManual','bulkManual'],
 ['observaciones','bulkApplyObs','bulkObs']
];
function openBulkTime(){
 if(!Cloud.admin()||!selectedSummaryKeys.size||bulkSaving)return;
 const ids=new Set(view.summary.map(g=>g.key));for(const key of selectedSummaryKeys)if(!ids.has(key))selectedSummaryKeys.delete(key);
 if(!selectedSummaryKeys.size){updateSummarySelectionUI();return;}
 $('bulkTimeIdentity').textContent=selectedSummaryKeys.size+' filas del periodo '+selectedPeriod()+' · distintas combinaciones PDV / distrito';
 for(const [,applyId,inputId] of BULK_TIME_FIELDS){$(applyId).checked=false;$(inputId).disabled=true;$(inputId).value='';}
 $('bulkTimeSaveStatus').textContent='';$('bulkTimeSaveStatus').classList.remove('is-error');
 $('bulkTimeDialog').showModal();
}
function numEquals(a,b){return a==null&&b==null||a!=null&&b!=null&&Number(a)===Number(b);}
async function saveBulkTime(e){
 if(e.submitter?.value!=='save')return;
 e.preventDefault();if(bulkSaving)return;
 if(!Cloud.admin())throw Error('No tienes permisos de administrador.');
 const patches={};
 for(const [prop,applyId,inputId] of BULK_TIME_FIELDS){
   if(!$(applyId).checked)continue;
   const raw=$(inputId).value.trim();
   if(prop==='observaciones'){patches[prop]=raw;continue;}
   const value=raw===''?null:Number(raw);
   if(value!==null&&(!Number.isFinite(value)||value<0)){
     $('bulkTimeSaveStatus').textContent='Valor inválido en '+prop+'.';$('bulkTimeSaveStatus').classList.add('is-error');return;
   }
   patches[prop]=value;
 }
 if(!Object.keys(patches).length){$('bulkTimeSaveStatus').textContent='Marca al menos un campo «Aplicar».';$('bulkTimeSaveStatus').classList.add('is-error');return;}
 const chosen=[...selectedSummaryKeys],period=selectedPeriod(),entries=[];
 for(const key of chosen){
  const row=fullRows.get(key);if(!row)continue;
  const existing=config.times[key]||{};
  const value={...existing,...patches};
  let changed=false;
  for(const [prop,newValue] of Object.entries(patches)){
    if(prop==='observaciones'?String(existing[prop]??'')!==String(newValue):!numEquals(existing[prop],newValue)){changed=true;break;}
  }
  if(changed)entries.push({row,data:value});
 }
 const status=$('bulkTimeSaveStatus'),button=$('btnSaveBulkTimes');
 if(!entries.length){status.textContent='Las filas seleccionadas ya tienen esos valores; no se modificó nada.';status.classList.remove('is-error');return;}
 if(!confirm('Se actualizarán '+entries.length+' filas en Supabase. Los OK previos de esas filas dejarán de estar vigentes. ¿Confirmar?'))return;
 bulkSaving=true;button.disabled=true;status.classList.remove('is-error');status.textContent='Guardando 0 de '+entries.length+' filas en Supabase…';updateSummarySelectionUI();
 try{
  await Cloud.saveTimesBulk(period,entries,patches,(saved,total)=>{status.textContent='Guardando '+saved+' de '+total+' filas en Supabase…';});
  if(selectedPeriod()!==period)throw Error('Cambió el periodo mientras se guardaban los tiempos. Recarga antes de editar nuevamente.');
  // Releer la configuración compartida para mostrar incluso cambios concurrentes
  // de otros administradores sobre campos que no se seleccionaron.
  const latest=await Cloud.loadConfig(period);config.times=latest.times||{};
  for(const {row} of entries)reviews.delete(row.key);
  selectedSummaryKeys.clear();$('bulkTimeDialog').close('saved');
  await calculate();syncStatus('Configuración múltiple guardada · '+entries.length+' filas · '+period);
  notify(entries.length+' filas guardadas en Supabase.');
 }catch(err){
  status.classList.add('is-error');status.textContent='No se completó el guardado: '+err.message+' Se recuperará la configuración de Supabase.';
  syncStatus('Guardado masivo no confirmado: '+err.message,true);notify(err.message,true);
  try{const latest=await Cloud.loadConfig(period);if(selectedPeriod()===period){config.times=latest.times||{};await calculate();}}catch(reloadError){status.textContent+=' Error de recarga: '+reloadError.message;}
 }finally{bulkSaving=false;button.disabled=false;updateSummarySelectionUI();}
}
function toggleExpandedSummary(){
 const shell=$('summaryTableShell'),expanded=shell.classList.toggle('expanded');
 document.body.classList.toggle('summary-table-expanded',expanded);
 $('btnExpandSummary').textContent=expanded?'Cerrar vista ampliada':'Ampliar tabla';$('btnExpandSummary').setAttribute('aria-pressed',String(expanded));
}
function toggleCompactSummary(){
 const shell=$('summaryTableShell'),compact=shell.classList.toggle('compact');
 $('btnCompactSummary').textContent=compact?'Vista normal':'Vista compacta';$('btnCompactSummary').setAttribute('aria-pressed',String(compact));
}
// El borrador de excepciones se mantiene aunque una fila quede fuera del filtro.
function tariffSearchNorm(value){return M.norm(value);}
function filteredTariffDistricts(){
 return tariffDistricts.filter(r=>Object.keys(selectedTariffFacets).every(facet=>!selectedTariffFacets[facet].size||selectedTariffFacets[facet].has(tariffFacetValue(r,facet))));
}
function tariffFacetOptions(facet){
 const unique=new Map();
 for(const r of tariffDistricts){
  const value=tariffFacetValue(r,facet);
  if(!unique.has(value))unique.set(value,{
   value, label:facet==='dept'?r.dept:facet==='prov'?r.prov+' · '+r.dept:r.dist+' · '+r.prov+' / '+r.dept
  });
 }
 const q=tariffSearchNorm($(ZFACETS[facet].search).value);
 return [...unique.values()].sort((a,b)=>a.label.localeCompare(b.label,'es')).filter(o=>tariffSearchNorm(o.label).includes(q));
}
function renderTariffFacets(){
 for(const [facet,cfg] of Object.entries(ZFACETS)){
  const chosen=selectedTariffFacets[facet],opts=tariffFacetOptions(facet),shown=opts.slice(0,100);
  const description=chosen.size===0?cfg.all:chosen.size===1?(facet==='dept'?[...chosen][0]:[...chosen][0].split('|').at(-1)):chosen.size+' seleccionados';
  const heading=cfg.label+' · '+description;
  $(cfg.summary).textContent=window.FacturacionI18n?.translateMessage(heading)||heading;
  $(cfg.list).innerHTML=shown.map(o=>`<label class="tariff-facet-option"><input type="checkbox" data-tariff-facet-key="${safe(o.value)}" data-tariff-facet-type="${facet}" ${chosen.has(o.value)?'checked':''}><span title="${safe(o.label)}">${safe(o.label)}</span></label>`).join('')||'<p class="tariff-facet-empty">Sin coincidencias</p>';
  const info=opts.length+' opciones · '+chosen.size+' seleccionadas'+(opts.length>shown.length?' · se muestran 100; escribe para buscar':'');
  $(cfg.count).textContent=window.FacturacionI18n?.translateMessage(info)||info;
 }
}
function updateTariffFacetFilters(){renderTariffFacets();renderTariffDistricts();}
function renderTariffDistricts(){
 const filtered=filteredTariffDistricts(),visible=filtered.slice(0,300);
 $('zoneRates').innerHTML=visible.map(r=>{
  const value=zoneRateDraft.get(r.key)??'',chosen=selectedTariffDistricts.has(r.key);
  return `<div class="zone-row ${chosen?'zone-row-selected':''}" data-zone-row="${safe(r.key)}"><label class="zone-check"><input type="checkbox" data-zone-select="${safe(r.key)}" ${chosen?'checked':''} aria-label="Seleccionar ${safe(r.dept)} / ${safe(r.prov)} / ${safe(r.dist)}"></label><span title="${safe(r.dept)}">${safe(r.dept)}</span><span title="${safe(r.prov)}">${safe(r.prov)}</span><span title="${safe(r.dist)}">${safe(r.dist)}</span><input aria-label="Tarifa zonal ${safe(r.dept)} / ${safe(r.prov)} / ${safe(r.dist)}" data-zone-key="${safe(r.key)}" type="number" step="0.01" min="0" placeholder="Estándar" value="${safe(value)}"></div>`;
 }).join('')||'<p class="tariff-no-matches">No hay distritos para la búsqueda.</p>';
 const remaining=filtered.length-visible.length;
 const chosenVisible=visible.filter(r=>selectedTariffDistricts.has(r.key)).length,header=$('zSelectVisible');
 header.checked=visible.length>0&&chosenVisible===visible.length;
 header.indeterminate=chosenVisible>0&&chosenVisible<visible.length;
 header.disabled=visible.length===0;
 header.setAttribute('aria-checked',header.indeterminate?'mixed':String(header.checked));
 $('zZoneCount').textContent=`${filtered.length} distritos encontrados · ${selectedTariffDistricts.size} seleccionados${remaining>0?` · mostrando los primeros ${visible.length}; refina la búsqueda para editar individualmente`:''}`;
 $('zSelectionCount').textContent=`${selectedTariffDistricts.size} ${selectedTariffDistricts.size===1?'distrito seleccionado':'distritos seleccionados'}`;
 $('zSelectFiltered').disabled=filtered.length===0;
 $('zClearSelected').disabled=selectedTariffDistricts.size===0;
 $('zApplyBatch').disabled=selectedTariffDistricts.size===0;
 $('zRemoveBatch').disabled=selectedTariffDistricts.size===0;
}
function openTariff(pdv){
 currentTariffPDV=pdv;tariffPeriod=selectedPeriod();
 const t=config.tariffs[pdv]||{mode:'ESTANDAR',standard:null,zones:{}};
 $('tariffIdentity').textContent=pdv+' · '+tariffPeriod;
 $('tMode').value=t.mode||'ESTANDAR';$('tStandard').value=t.standard??'';
 const distinct=new Map();
 for(const r of rows)if(r.pdv===pdv){const key=M.districtKey(r.dept,r.prov,r.dist);distinct.set(key,{key,dept:M.norm(r.dept),prov:M.norm(r.prov),dist:M.norm(r.dist)});}
 for(const k of Object.keys(t.zones||{}))if(!distinct.has(k)){
  const [dept='',prov='',...rest]=k.split('|');distinct.set(k,{key:k,dept,prov,dist:rest.join('|')});
 }
 tariffDistricts=[...distinct.values()].sort((a,b)=>a.dept.localeCompare(b.dept)||a.prov.localeCompare(b.prov)||a.dist.localeCompare(b.dist));
 zoneRateDraft=new Map(tariffDistricts.map(r=>[r.key,t.zones?.[r.key]===undefined?'':String(t.zones[r.key])]));
 selectedTariffDistricts.clear();
 for(const facet of Object.keys(selectedTariffFacets))selectedTariffFacets[facet].clear();
 for(const id of ['zSearchDept','zSearchProv','zSearchDist','zBatchAmount'])$(id).value='';
 for(const id of ['zMultiDept','zMultiProv','zMultiDist'])$(id).open=false;
 toggleZones();renderTariffFacets();renderTariffDistricts();$('tariffSaveStatus').textContent='';$('tariffDialog').showModal();
}
function toggleZones(){$('zonesBox').hidden=$('tMode').value!=='ZONAL';}
function applyTariffBatch(clear=false){
 if(!selectedTariffDistricts.size)return notify('Selecciona al menos un distrito.',true);
 let value='';
 if(!clear){
  value=$('zBatchAmount').value.trim();const n=M.num(value);
  if(!value||n===null||n<0)return notify('Ingresa una tarifa zonal válida, de cero o más.',true);
  value=String(n);
 }
 for(const key of selectedTariffDistricts)zoneRateDraft.set(key,value);
 renderTariffDistricts();
 $('tariffSaveStatus').classList.remove('is-error');
 $('tariffSaveStatus').textContent=clear?'Excepciones retiradas de '+selectedTariffDistricts.size+' distritos. Pulsa Guardar tarifas para confirmar.':'Tarifa aplicada a '+selectedTariffDistricts.size+' distritos. Pulsa Guardar tarifas para confirmar.';
}
async function saveTariff(){
 if(!Cloud.admin())throw Error('No autorizado.');
 if(tariffPeriod!==selectedPeriod())throw Error('Cambió el periodo; vuelve a abrir el tarifario antes de guardar.');
 const standard=M.num($('tStandard').value);
 if(standard==null||standard<0)throw Error('Debes definir una tarifa estándar (puede ser 0).');
 const zones={};
 if($('tMode').value==='ZONAL')for(const [key,raw] of zoneRateDraft){
  if(!String(raw).trim())continue;
  const n=M.num(raw);if(n===null||n<0)throw Error('Tarifa zonal inválida para '+key.replaceAll('|',' / '));
  zones[key]=n;
 }
 const value={...(config.tariffs[currentTariffPDV]||{}),mode:$('tMode').value,standard,zones,updatedAt:new Date().toISOString()};
 await Cloud.saveTariff(tariffPeriod,currentTariffPDV,value);
 for(const [k,g] of fullRows)if(g.pdv===currentTariffPDV)reviews.delete(k);
 config.tariffs[currentTariffPDV]=value;await calculate();
 syncStatus('Tarifas guardadas en Supabase · '+tariffPeriod);
 notify('Tarifario guardado en Supabase para '+currentTariffPDV);
}
async function previewTariffsFile(file) {
 if(!file)return;
 if(!Cloud.admin())return notify('Solo administradores pueden importar tarifas.',true);
 const status=$('tariffBulkStatus');status.textContent='Leyendo tarifario Excel…';
 try{
  if(!window.XLSX||!window.FacturacionTarifasMasivas)throw Error('No se cargó el lector de tarifarios Excel.');
  const book=XLSX.read(await file.arrayBuffer(),{type:'array',raw:true});
  const report=window.FacturacionTarifasMasivas.parseWorkbook(book);
  tariffImportDraft={period:selectedPeriod(),name:file.name,report};
  const allZones=new Set((rows||[]).map(r=>r.pdv+'|'+M.districtKey(r.dept,r.prov,r.dist)));
  const matched=report.valid.filter(r=>allZones.has(r.pdv+'|'+r.key)).length;
  const external=report.valid.length-matched;
  const missingStandard=report.entries.filter(r=>!Object.hasOwn(r,'standard')&&M.num(config.tariffs?.[r.pdv]?.standard)==null).length;
  $('tariffImportPeriod').textContent=`${file.name} · Periodo ${selectedPeriod()} · Hoja ${report.sheet}`;
  $('tariffImportSummary').textContent=`${fnum(report.sourceRows,0)} filas del Excel · ${report.entries.length} PDV · ${fnum(report.valid.length,0)} zonas válidas · ${report.conflicts.length} conflictos · ${report.duplicates.length} duplicados idénticos · ${report.invalid.length} inválidas · ${report.standardRows} filas de estándar. ${matched} zonas con guías del periodo; ${external} otras localidades se conservan para futuras cargas. ${missingStandard} PDV no tienen tarifa estándar registrada; otras zonas de esos PDV seguirán sin tarifa.`;
  $('tariffImportRows').innerHTML=report.valid.slice(0,80).map(r=>`<tr><td>${r.row}</td><td>${safe(r.pdv)}</td><td>${safe(r.dept)}</td><td>${safe(r.prov)}</td><td>${safe(r.dist)}</td><td>${money(r.rate)}</td></tr>`).join('') || '<tr><td colspan="6">No hay tarifas válidas para importar.</td></tr>';
  const issues=[...report.conflicts.map(x=>`${x.pdv}: ${x.dept} / ${x.prov} / ${x.dist} → ${x.options.map(o=>`fila ${o.row}: S/ ${o.rate}`).join(' y ')} (omitido)`), ...report.standardConflicts.map(x=>`Tarifa estándar contradictoria en ${x.pdv}: filas ${x.first} y ${x.second} (omitida)`), ...report.invalid.slice(0,5).map(x=>`Fila ${x.row}: PDV o tarifa inválida (${x.pdv||'sin PDV'} / ${x.value??'vacío'})`)];
  $('tariffImportIssues').textContent=issues.length?'Incidencias: '+issues.slice(0,12).join(' | ')+(issues.length>12?' …':''):'Sin conflictos de importación.';
  $('btnTariffImportIssues').hidden=!(report.conflicts.length||report.invalid.length||report.standardConflicts.length||report.duplicates.length);
  $('btnConfirmTariffImport').disabled=report.entries.length===0;
  $('tariffImportSaveStatus').textContent='';
  $('tariffImportDialog').showModal();
  status.textContent=`Excel revisado: ${fnum(report.valid.length,0)} tarifas válidas · ${report.entries.length} PDV. Confirma para guardar.`;
 }catch(e){tariffImportDraft=null;status.textContent='No se pudo importar: '+e.message;notify('Tarifario: '+e.message,true);}
}
async function saveTariffImport(){
 if(!tariffImportDraft||tariffImportSaving)return;
 if(tariffImportDraft.period!==selectedPeriod())return notify('Cambió el periodo; carga de nuevo el Excel.',true);
 const report=tariffImportDraft.report;
 if(!report.entries.length)return;
 tariffImportSaving=true;const b=$('btnConfirmTariffImport'),cancel=$('tariffImportCancel'),status=$('tariffImportSaveStatus');
 b.disabled=true;cancel.disabled=true;$('tariffImportX').disabled=true;status.textContent='Guardando todas las tarifas en una sola transacción de Supabase…';
 try{
  const res=await Cloud.importTariffsBulk(tariffImportDraft.period,report.entries);
  const fresh=await Cloud.loadConfig(selectedPeriod());
  config.tariffs=fresh.tariffs||{};
  await calculate();
  $('tariffBulkStatus').textContent=`Guardado confirmado: ${res.pdvs} PDV y ${res.zonas} tarifas zonales · ${selectedPeriod()}.`;
  syncStatus('Tarifario masivo sincronizado · '+selectedPeriod());
  notify('Tarifas masivas guardadas en Supabase: '+res.pdvs+' PDV.');
  tariffImportDraft=null;
  $('tariffImportDialog').close();
 }catch(e){
  status.textContent='Error: '+e.message+'. No se confirmó la importación. Si la subida terminó antes de fallar la recarga, comprueba tarifas en Supabase.';
  status.classList.add('is-error');notify('No se pudo confirmar la importación: '+e.message,true);
 }finally{tariffImportSaving=false;b.disabled=false;cancel.disabled=false;$('tariffImportX').disabled=false;}
}
async function downloadTariffIssues(){
 const report=tariffImportDraft?.report;if(!report)return;
 const sheet=[['TIPO','FILA','PDV','DEPARTAMENTO','PROVINCIA','DISTRITO','DETALLE']];
 for(const x of report.conflicts)sheet.push(['CONFLICTO',x.options.map(o=>o.row).join(','),x.pdv,x.dept,x.prov,x.dist,x.options.map(o=>`Fila ${o.row}: S/ ${o.rate}`).join('; ')]);
 for(const x of report.invalid)sheet.push(['INVALIDO',x.row,x.pdv||'',x.dept||'',x.prov||'',x.dist||'',String(x.value??'')]);
 for(const x of report.standardConflicts)sheet.push(['ESTANDAR CONFLICTO',x.first+'/'+x.second,x.pdv,'','','','No se importó la tarifa estándar']);
 for(const x of report.duplicates)sheet.push(['DUPLICADO IGUAL',x.row,x.pdv,'','','',x.key+' · S/ '+x.rate]);
 try{const book=newStyledWorkbook();addStyledSheet(book,'INCIDENCIAS',sheet,[25,13,15,19,22,28,64]);await downloadStyledWorkbook(book,`INCIDENCIAS_TARIFARIO_${tariffImportDraft.period}`);}catch(e){notify('Error exportando incidencias: '+e.message,true);}
}
async function downloadTariffsBulk(){
 if(!Cloud.admin())return notify('Solo administradores pueden exportar el tarifario completo.',true);
 try{
  if(!window.XLSX||!window.FacturacionTarifasMasivas)throw Error('Lector Excel no disponible.');
  const scope=$('tariffExportScope').value,all=Object.entries(config.tariffs||{}),chosen=scope==='FILTER'&&selectedPDVs.size?all.filter(([p])=>selectedPDVs.has(p)):all;
  if(!chosen.length)return notify('No hay tarifas configuradas para los PDV elegidos.',true);
  const {book,rows:exportRows,pdvs}=window.FacturacionTarifasMasivas.workbookExport(XLSX,selectedPeriod(),Object.fromEntries(chosen),rows);
  const styled=newStyledWorkbook();for(const name of book.SheetNames){const sh=book.Sheets[name];addStyledSheet(styled,name,XLSX.utils.sheet_to_json(sh,{header:1,raw:true,defval:null}),sh['!cols']?.map(c=>c.wch));}
  await downloadStyledWorkbook(styled,`TARIFARIO_PDV_${selectedPeriod()}_${scope==='FILTER'&&selectedPDVs.size?'FILTRO':'TODOS'}`);
  $('tariffBulkStatus').textContent=`Descargado: ${pdvs} PDV · ${fnum(exportRows,0)} tarifas zonales · hojas R4 y ESTANDAR_PDV.`;
 }catch(e){$('tariffBulkStatus').textContent='Error al descargar: '+e.message;notify(e.message,true);}
}
async function saveRules(){
 if(!Cloud.admin())throw Error('No autorizado.');
 const rate=M.num($('rate').value),step=M.num($('step').value),maxExcess=M.num($('maxExcess').value),min=M.num($('minGuides').value);
 if(rate==null||rate<0||rate>100||step==null||step<=0||maxExcess==null||maxExcess<0||min==null||min<1||!Number.isInteger(min))throw Error('Revisa valores (0-100%, bloque positivo, máximo >=0, mínimo entero >=1).');
 const rule={rate,step,maxExcess},ref=$('refPeriod').value||selectedPeriod();
 await Cloud.saveRules(selectedPeriod(),rule,min,ref);
 reviews.clear();config.rule=rule;config.minGuides=min;config.refPeriod=ref;
 renderExamples();await calculate();syncStatus('Reglas guardadas en Supabase · '+selectedPeriod());notify('Reglas sincronizadas en Supabase.');
}
async function backupDraft(){
 if(!Cloud.admin())return notify('Solo el administrador puede respaldar el borrador.',true);
 const p=selectedPeriod(),src=await get('dataset',p);
 if(!src?.rows?.length)return notify('No hay un borrador local para respaldar en '+p+'.',true);
 const exportable={formato:'FACTURACION_PDV_BORRADOR_V23',periodo:p,generado_en:new Date().toISOString(),
   fuente:{id:p,rows:src.rows,stats:src.stats,headers:src.headers,file:src.file,uploadedAt:src.uploadedAt}};
 const blob=new Blob([JSON.stringify(exportable)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);
 const link=document.createElement('a');link.href=url;link.download='RESPALDO_FACTURACION_'+p+'.json';document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30000);notify('Respaldo JSON generado para '+p+'.');
}
async function restoreDraft(file){
 if(!Cloud.admin()||!file)return;
 if(file.size>100*1024*1024)throw Error('El respaldo supera 100 MB.');
 const data=JSON.parse(await file.text());
 if(data?.formato!=='FACTURACION_PDV_BORRADOR_V23'||!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(data.periodo))throw Error('El archivo no es un respaldo válido de Facturación V2.3.');
 const raw=data.fuente?.rows;
 if(!Array.isArray(raw)||!raw.length||raw.length>500000)throw Error('El respaldo no contiene una cantidad válida de guías.');
 const clean=raw.map(r=>({guia:M.norm(r.guia),pdv:M.normalizePDV(r.pdv),dept:M.norm(r.dept),prov:M.norm(r.prov),dist:M.norm(r.dist),
   horas:M.num(r.horas),fecha:String(r.fecha||''),period:data.periodo,recepcionAt:r.recepcionAt||null,entregaAt:r.entregaAt||null}));
 if(clean.some(r=>!r.guia||!r.pdv||!r.dept||!r.prov||!r.dist||r.horas===null||r.horas<0))throw Error('El respaldo contiene guías incompletas o inválidas.');
 const existing=await get('dataset',data.periodo);
 if(existing?.rows?.length&&!confirm('Ya existen '+existing.rows.length+' guías locales de '+data.periodo+'. ¿Deseas reemplazar el borrador de ese periodo con este respaldo?'))return;
 await put('dataset',{id:data.periodo,rows:clean,stats:{...data.fuente.stats,valid:clean.length},headers:data.fuente.headers||[],file:data.fuente.file||file.name,
   uploadedAt:'Restaurado '+new Date().toISOString(),remoteVersion:0,sourceId:crypto.randomUUID()});
 $('period').value=data.periodo;rememberWorkingState();await loadPeriod();notify('Borrador restaurado: '+clean.length.toLocaleString('es-PE')+' guías en '+data.periodo+'.');
 await saveCloudDraft({automatic:true});
}
async function saveDialog(e,id,callback,statusId){
 if(e.submitter?.value!=='save')return;
 e.preventDefault();const btn=e.submitter,status=$(statusId);btn.disabled=true;
 status.classList.remove('is-error');status.textContent='Guardando en Supabase, no cierres la pestaña…';
 try{await callback();status.textContent='Guardado en Supabase.';$(id).close('saved');}
 catch(err){status.classList.add('is-error');status.textContent='No se guardó: '+err.message;syncStatus('Error de guardado: '+err.message,true);notify('Error de guardado: '+err.message,true);console.error(err);}
 finally{btn.disabled=false;}
}
const validBillingPeriod=p=>/^\d{4}-(0[1-9]|1[0-2])$/.test(String(p));
let periodImportFiles=[],periodImportKind='files';
function periodDialogStatus(text){$('periodImportStatus').textContent=text;}
async function openPeriodImport(files=null){
 if(!Cloud.admin())return notify('Solo un administrador puede importar borradores.',true);
 if(importing||periodLoading||cloudDraftBusy||$('periodImportDialog').open)return notify('Hay una operación del periodo en curso.',true);
 periodImportKind=files===null?'existing':'files';periodImportFiles=files||[];
 if(periodImportKind==='files'&&!periodImportFiles.length)return;
 if(periodImportFiles.some(f=>f.size>80*1024*1024)){notify('Excel superior a 80 MB; divide en varios archivos.',true);return;}
 const existing=periodImportKind==='existing';
 $('periodSourceField').hidden=!existing;$('periodSource').required=existing;$('periodSource').value=selectedPeriod();
 $('periodDestination').value=existing?'':selectedPeriod();$('periodImportMode').value='append';$('periodOnlyDates').checked=false;
 $('periodOnlyDatesField').hidden=existing;$('periodImportFiles').hidden=existing;
 $('periodImportFiles').textContent=periodImportFiles.map(f=>f.name).join('\n');
 $('periodImportTitle').textContent=existing?'Asignar periodo a carga existente':'Guardar carga por periodo';
 $('periodImportDesc').textContent=existing?'Elige el periodo de origen y el nuevo periodo.':'Selecciona el periodo de facturación antes de guardar.';
 $('periodImportNote').textContent=existing?'Se copiarán las guías al periodo de destino. El borrador de origen se conserva como respaldo; no se trasladan tarifas, tiempos ni revisiones.':'Por defecto se conservan las fechas reales de reparto y todas las guías válidas. El periodo es una asignación de facturación.';
 $('periodAvailable').textContent='';periodDialogStatus('');$('periodImportDialog').showModal();
 try{const local=(await getKeys('dataset')).filter(validBillingPeriod);let remote=[];try{const q=await Cloud.create().from('facturacion_borradores').select('periodo').order('periodo',{ascending:false});if(!q.error)remote=(q.data||[]).map(x=>x.periodo).filter(validBillingPeriod);}catch(_){/* local periods remain available */}
  if($('periodImportDialog').open&&!importing)$('periodAvailable').textContent='Periodos disponibles (local / Supabase): '+([...new Set([...local,...remote])].sort().reverse().join(' · ')||'—');
 }catch(_){/* not essential to import */}
}
function finishPeriodDialog(){if(importing)return;periodImportFiles=[];$('fileInput').value='';if($('periodImportDialog').open)$('periodImportDialog').close();}
// Accept the new liquidation workbook without changing the legacy billing motor.
function billingSheetName(book){
 const name=book.SheetNames.find(n=>M.norm(n).replace(/[^A-Z0-9]/g,'')==='GUIADETALLADA');
 return {name:name||book.SheetNames[0],detailed:!!name};
}
function parseDetailedBillingMatrix(matrix,period){
 const key=v=>M.norm(v).replace(/[^A-Z0-9]/g,'');
 const headAt=matrix.findIndex(r=>Array.isArray(r)&&r.some(v=>['WAYBILLNO','GUIA','NUMERODEGUIA'].includes(key(v))));
 if(headAt<0)throw Error('GUIA DETALLADA: no se encontró el encabezado de guía.');
 const head=matrix[headAt],keys=head.map(key),find=(...names)=>names.map(n=>keys.indexOf(n)).find(i=>i>=0)??-1;
 const cols={guia:find('WAYBILLNO','GUIA','NUMERODEGUIA'),dept:find('RECEIVERPROVINCENAME','DEPARTAMENTO'),prov:find('RECEIVERCITYNAME','PROVINCIA'),dist:find('RECEIVERAREANAME','DISTRITO'),pdv:find('SIGNNETWORKNAME','PDV'),start:head.findIndex(v=>String(v??'').trim()==='末端派送起点'||['INICIOREPARTO','FECHAHORARECEPCION'].includes(key(v))),end:find('SIGNTIME','FECHAHORAENTREGA','FECHAHORAFIRMA')};
 const missing=Object.keys(cols).filter(k=>cols[k]<0);if(missing.length)throw Error('GUIA DETALLADA: faltan columnas obligatorias: '+missing.join(', '));
 const core=window.IncidenciasCore;if(!core?.limaMoment)throw Error('No se cargó el lector de fechas de incidencias.');
 const normalized=[['GUIA','DEPARTAMENTO','PROVINCIA','DISTRITO','PDV','HORAS','FECHA','FECHA_HORA_RECEPCION','FECHA_HORA_ENTREGA']];
 for(const row of matrix.slice(headAt+1)){
  if(!Array.isArray(row)||row.every(v=>v==null||v===''))continue;
  const start=core.limaMoment(row[cols.start]),end=core.limaMoment(row[cols.end]);
  const hours=start&&end?(Date.parse(end)-Date.parse(start))/3600000:null;
  // Calendar date in Peru, not the UTC date of an evening signature.
  const date=end?new Date(Date.parse(end)-5*3600000).toISOString().slice(0,10):'';
  normalized.push([row[cols.guia],row[cols.dept],row[cols.prov],row[cols.dist],row[cols.pdv],hours,date,start,end]);
 }
 const parsed=M.parseMatrix(normalized,period);return {...parsed,headers:head};
}
async function parseBillingFiles(files,period){
 if(!window.XLSX)throw Error('No se cargó el lector Excel.');const parts=[];
 for(let n=0;n<files.length;n++){
  const file=files[n];periodDialogStatus(`Leyendo ${n+1}/${files.length}: ${file.name}`);await new Promise(r=>setTimeout(r,20));
  try{const book=window.XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true,raw:true}),{name,detailed}=billingSheetName(book),sh=book.Sheets[name];
   if(!sh)throw Error('No se encontró la hoja de Excel.');
   const matrix=window.XLSX.utils.sheet_to_json(sh,{header:1,raw:true,defval:''});
   const parsed=detailed?parseDetailedBillingMatrix(matrix,period):M.parseMatrix(matrix,period);
   parts.push({...parsed,file:file.name});
  }catch(e){throw Error(file.name+': '+e.message);}
 }
 return parts;
}
// Keep the original date and delivery evidence; assignment is independent of calendar month.
function mergeBillingParts(parts,period,{onlyMonth=false}={}){
 const seen=new Map(),stats={valid:0,invalid:0,duplicates:0,pdvConflicts:0,high:0,missingDate:0,months:{},sourceRows:0,excludedOtherMonths:0};
 let outside=0;
 for(const part of parts){
  for(const key of ['invalid','duplicates','pdvConflicts','sourceRows'])stats[key]+=Number(part.stats?.[key])||0;
  stats.excludedOtherMonths+=Number(part.stats?.excludedOtherMonths)||0;
  for(const row of part.rows){
   const date=String(row.fecha||''),hasMonth=/^\d{4}-\d{2}-\d{2}$/.test(date),different=hasMonth&&date.slice(0,7)!==period;
   if(different){outside++;if(onlyMonth){stats.excludedOtherMonths++;continue;}}
   const old=seen.get(row.guia);if(old){stats.duplicates++;if(old.pdv!==row.pdv)stats.pdvConflicts++;}
   if(!old||date>=String(old.fecha||'')){
    // Repeated imports should not erase separately linked timestamps for the same PDV.
    const evidence=old&&old.pdv===row.pdv&&old.fecha===row.fecha&&!row.recepcionAt&&!row.entregaAt?{recepcionAt:old.recepcionAt||null,entregaAt:old.entregaAt||null}:{};
    seen.set(row.guia,{...row,...evidence,period});
   }
  }
 }
 const result=[...seen.values()];stats.valid=result.length;
 for(const row of result){const date=String(row.fecha||'');if(!date)stats.missingDate++;else if(/^\d{4}-\d{2}-\d{2}$/.test(date)){const m=date.slice(0,7);stats.months[m]=(stats.months[m]||0)+1;}if(row.horas>720)stats.high++;}
 return {rows:result,stats,outside,headers:parts.find(x=>x.headers?.length)?.headers||[],file:[...new Set(parts.map(x=>x.file).filter(Boolean))].join(' · ').slice(0,2000)};
}
async function billingPeriodSource(period,remote){
 const local=await get('dataset',period);
 if(local?.rows?.length){
  if(remote&&local.remoteVersion!==remote.version&&!confirm(`El borrador LOCAL de ${period} difiere de Supabase v${remote.version}. ¿Usar la copia local? Si cancelas, podrás recuperar el borrador de Supabase primero.`))throw Error('Operación cancelada para proteger el borrador remoto.');
  return local;
 }
 if(remote){periodDialogStatus('Recuperando borrador de '+period+'…');return safeDraftSource(await Drafts.download(remote),period);}
 return null;
}
async function commitPeriodImport(e){
 e.preventDefault();if(!Cloud.admin()||importing||periodLoading||cloudDraftBusy)return;
 const dest=$('periodDestination').value,origin=$('periodSource').value,kind=periodImportKind,mode=$('periodImportMode').value,uid=Cloud.user()?.id;
 if(!validBillingPeriod(dest)||kind==='existing'&&(!validBillingPeriod(origin)||origin===dest)){periodDialogStatus('Selecciona periodos válidos y distintos para origen y destino.');return;}
 importing=true;for(const id of ['periodImportConfirm','periodImportCancel','periodSource','periodDestination','periodImportMode','periodOnlyDates','period'])$(id).disabled=true;$('btnClose').disabled=true;
 let committed=false,completed=false;
 try{
  const destMeta=await Drafts.meta(dest),previous=await get('dataset',dest);
  let incoming;
  if(kind==='existing'){
   const source=await billingPeriodSource(origin,await Drafts.meta(origin));if(!source?.rows?.length)throw Error('No hay carga guardada en el periodo de origen '+origin+'.');incoming=[source];
  }else{incoming=await parseBillingFiles(periodImportFiles,dest);}
  const next=mergeBillingParts(incoming,dest,{onlyMonth:kind==='files'&&$('periodOnlyDates').checked});
  if(!next.rows.length)throw Error('Ninguna guía válida para el periodo seleccionado.');
  if(next.outside&&!confirm(`${next.outside} registros tienen fecha de reparto de otro mes. ${kind==='files'&&$('periodOnlyDates').checked?'Se excluirán los que no correspondan al mes.':'Se conservarán sus fechas reales y se asignarán al periodo elegido.'}\n\n¿Continuar?`))return;
  if(previous?.rows?.length||destMeta){
   if(!confirm(`El periodo ${dest} ya tiene una carga ${destMeta?'en Supabase'+(previous?.rows?.length?' y local':''):'local'}. ¿${mode==='append'?'Complementar y actualizar las guías repetidas':'REEMPLAZAR toda la carga del destino'}? Los cierres finalizados no cambian.`))return;
  }
  let merged=next;
  if(mode==='append'&&(previous?.rows?.length||destMeta)){
   const base=await billingPeriodSource(dest,destMeta);if(base)merged=mergeBillingParts([base,next],dest);
  }
  if(merged.rows.length>500000)throw Error('La carga supera 500 000 guías.');
  if(!Cloud.admin()||Cloud.user()?.id!==uid)throw Error('Cambió la sesión. Se canceló la operación.');
  periodDialogStatus('Guardando borrador local de '+dest+'…');
  await put('dataset',{id:dest,rows:merged.rows,stats:merged.stats,headers:merged.headers,file:merged.file,uploadedAt:new Date().toISOString(),remoteVersion:0,sourceId:crypto.randomUUID()});
  committed=true;$('period').value=dest;rememberWorkingState();
  // Reset stale results before loading the destination configuration.
  rows=merged.rows;sourceStats=merged.stats;result=null;view={details:[],summary:[],totals:null};fullRows.clear();sourceSignatures.clear();
  periodDialogStatus('Sincronizando borrador de '+dest+' con Supabase…');
  const synced=await saveCloudDraft({automatic:true,expectedOverride:destMeta?.version||0});
  await loadPeriod({skipRemote:true});
  setStatus(`Periodo ${dest} · ${fnum(merged.rows.length,0)} guías · ${synced?'guardado en Supabase':'guardado localmente, pendiente de sincronizar'}`);
  if(!synced)draftStatus('Carga local conservada. Revisa la versión remota y pulsa Guardar borrador en Supabase.',true);
  notify(`Periodo ${dest}: ${fnum(merged.rows.length,0)} guías ${synced?'guardadas en Supabase':'guardadas solo localmente'}.`,!synced);completed=true;
 }catch(err){console.error(err);periodDialogStatus((committed?'La carga local se guardó en '+dest+'. No repitas la importación. ':'No se completó la carga: ')+err.message);notify((committed?'Carga local conservada: ':'No se completó: ')+err.message,true);if(committed){completed=true;syncStatus('No se pudo cargar la configuración del destino; recarga antes de liquidar.',true);result=null;view={details:[],summary:[],totals:null};try{renderAll();}catch(_){/* cierre sigue bloqueado */}}}
 finally{importing=false;for(const id of ['periodImportConfirm','periodImportCancel','periodSource','periodDestination','periodImportMode','periodOnlyDates'])$(id).disabled=false;$('period').disabled=!!periodLoading;renderCloseStatus();if(completed)finishPeriodDialog();}
}
/* Exportaciones con formato real ExcelJS, sin alterar los cálculos. */
function newStyledWorkbook(){if(!window.ExcelJS)throw Error('No se cargó ExcelJS. Revisa la conexión y actualiza la página.');const book=new window.ExcelJS.Workbook();book.creator='Facturación PDV';return book;}
const factBorder={top:{style:'thin',color:{argb:'FFD0DBE8'}},left:{style:'thin',color:{argb:'FFD0DBE8'}},bottom:{style:'thin',color:{argb:'FFD0DBE8'}},right:{style:'thin',color:{argb:'FFD0DBE8'}}};
const factFill=color=>({type:'pattern',pattern:'solid',fgColor:{argb:color}});
function addStyledSheet(book,name,data,widths){
 const sheet=book.addWorksheet(name,{views:[{state:'frozen',ySplit:1,showGridLines:false}]});
 const headers=data[0]||[],cols=Math.max(headers.length,...data.slice(0,1).map(r=>r.length));if(!cols)return sheet;
 const notes=name==='REGLAS'||name==='INSTRUCCIONES';
 const lastIsTotal=data.length>1&&String(data[data.length-1][0]).startsWith('TOTAL FILTRADO');
 const sample=data.slice(1,151);
 for(let j=0;j<cols;j++){
  const header=String(headers[j]??'');const maxLen=sample.reduce((m,r)=>Math.max(m,String(r[j]??'').length),0);
  sheet.getColumn(j+1).width=widths?.[j]||Math.min(notes&&j===1?85:45,Math.max(12,Math.min(header.length+2,32),Math.min(maxLen+2,45)));
  if(notes&&j===1)sheet.getColumn(j+1).width=Math.max(55,sheet.getColumn(j+1).width);
 }
 for(let i=0;i<data.length;i++){
  const row=sheet.addRow(data[i]);const head=i===0,total=lastIsTotal&&i===data.length-1;
  let rowLines=1;
  for(let j=0;j<cols;j++){
   const cell=row.getCell(j+1),header=String(headers[j]??'').toUpperCase(),v=cell.value;
   const cash=/S\/|现有派费/.test(header),percent=/%/.test(header),hours=/(?: H$|^HORAS|^TIEMPO|^UMBRAL|^EXCESO|PROMEDIO)/.test(header),count=/^(GUIAS|DISTRITOS|FILAS|SIN CALCULO)/.test(header);
   const wrap=head||notes||typeof v==='string'&&v.length>sheet.getColumn(j+1).width;
   cell.border=factBorder;cell.font={name:'Calibri',size:11,bold:head||total,color:{argb:head?'FFFFFFFF':total?'FF163A61':'FF24364B'}};
   cell.fill=factFill(head?'FF1C395F':total?'FFDCEAF8':i%2===0?'FFF4F8FC':'FFFFFFFF');
   cell.alignment={vertical:'middle',horizontal:head?'center':typeof v==='number'?'right':'left',wrapText:!!wrap};
   if(typeof v==='number'){if(cash)cell.numFmt='"S/" #,##0.00;[Red]-"S/" #,##0.00';else if(percent)cell.numFmt='0.00"%"';else if(hours)cell.numFmt='#,##0.00';else if(count)cell.numFmt='#,##0';}
   if(!head&&wrap&&typeof v==='string')rowLines=Math.max(rowLines,Math.ceil(v.length/Math.max(1,sheet.getColumn(j+1).width-2)));
  }
  row.height=head?32:Math.min(409,Math.max(17,rowLines*15+3));
 }
 if(!notes)sheet.autoFilter={from:{row:1,column:1},to:{row:Math.max(1,data.length-(lastIsTotal?1:0)),column:cols}};
 return sheet;
}
function exportFilename(name){return String(name||'FACTURACION').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/[. ]+$/,'').slice(0,150)||'FACTURACION';}
function downloadExportBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
async function downloadStyledWorkbook(book,name){const bytes=await book.xlsx.writeBuffer();downloadExportBlob(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),exportFilename(name)+'.xlsx');}
let batchExportBusy=false;
function batchExportStatus(msg,error=false){const el=$('batchExportStatus');el.textContent=msg;el.classList.toggle('is-error',error);setStatus(msg);}
async function exportBatch(kind){
 if(!Cloud.admin())return notify('Acción restringida.',true);if(!incidenciasReady||periodLoading)return notify('Verifica el calendario antes de exportar importes.',true);if(batchExportBusy)return;
 const buttons=['btnExport','btnZipPDVs','btnExportGroups'].map($);batchExportBusy=true;buttons.forEach(b=>b.disabled=true);
 try{
  if(!result)throw Error('No hay información que exportar.');
  applyFilters();
  const allGroups=kind==='groups'&&$('groupExportScope').value==='ALL';
  const base=M.num($('simHours').value);if(base==null||base<=0)throw Error('Ingresa un umbral de simulación válido y mayor que cero.');
  const settings=structuredClone({...config,period:selectedPeriod(),refPeriod:$('refPeriod').value}),stats=structuredClone(sourceStats||{}),period=settings.period;
  const membership=new Map(pdvGroupMembership),groups=structuredClone(pdvGroups),groupNames=new Map([...membership].map(([p,id])=>[p,groups.find(g=>g.id===id)?.nombre||'SIN GRUPO']));
  const details=allGroups?result.details:view.details,summary=allGroups?accumulate(details).summary:view.summary;
  if(!details.length)throw Error('No hay guías para exportar en el alcance seleccionado.');
  const fullCounts=FP.counts(result.details),snap=await penExportSnapshot(period,penScope(details,allGroups));if(period!==selectedPeriod()||!Cloud.admin())throw Error('Cambió el periodo o sesión.');
  const approvals=new Map(summary.map(g=>[g.key,approvalFor(g)]));
  const ctx={base,membership,groups,groupNames,approvals};
  const buckets=new Map();
  const groupById=new Map(groups.map(g=>[g.id,g.nombre]));
  const keyFor=pdv=>kind==='pdv'?pdv:(membership.get(pdv)||'__SIN_GRUPO__');
  const nameFor=key=>kind==='pdv'?key:(groupById.get(key)||'SIN_AGRUPACION');
  for(const r of details){const key=keyFor(r.pdv);if(!buckets.has(key))buckets.set(key,{name:nameFor(key),details:[],summary:[],pdvs:new Set()});const b=buckets.get(key);b.details.push(r);b.pdvs.add(r.pdv);}
  for(const g of summary)buckets.get(keyFor(g.pdv))?.summary.push(g);
  if(allGroups&&snap)for(const r of snap.registros){const key=keyFor(r.pdv);if(!buckets.has(key))buckets.set(key,{name:nameFor(key),details:[],summary:[],pdvs:new Set()});buckets.get(key).pdvs.add(r.pdv);}
  const entries=[...buckets.values()].sort((a,b)=>a.name.localeCompare(b.name,'es'));
  const subSnap=b=>snap?FP.scoped(snap,new Set([...b.pdvs].map(M.normalizePDV))):null;
  const makeBook=b=>penAddSheets(buildExportWorkbook(b.summary,b.details,{...settings,tariffs:Object.fromEntries(Object.entries(settings.tariffs||{}).filter(([p])=>b.pdvs.has(p)))},stats,ctx),subSnap(b),b.details,fullCounts,p=>groupNames.get(p)||'SIN GRUPO');
  // Un único grupo se descarga directamente; por PDV siempre se entrega ZIP.
  if(kind==='groups'&&entries.length===1){const b=entries[0];batchExportStatus('Generando Excel de '+b.name+'…');const bytes=await makeBook(b).xlsx.writeBuffer();if(!Cloud.admin()||selectedPeriod()!==period)throw Error('Se cambió el periodo o la sesión; se canceló la exportación.');downloadExportBlob(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),exportFilename(`FACTURACION_${period}_GRUPO_${b.name}`)+'.xlsx');batchExportStatus(`Excel generado: ${b.name} · ${fnum(b.details.length,0)} guías.`);return;}
  if(!window.JSZip)throw Error('No se cargó JSZip. Revisa la conexión y actualiza la página.');
  const zip=new window.JSZip();
  for(let i=0;i<entries.length;i++){
   if(!Cloud.admin()||selectedPeriod()!==period)throw Error('Se cambió el periodo o la sesión; se canceló la exportación.');
   const b=entries[i];batchExportStatus(`Generando Excel ${i+1}/${entries.length}: ${b.name} · ${fnum(b.details.length,0)} guías…`);
   await new Promise(r=>setTimeout(r,0));
   const workbook=makeBook(b),bytes=await workbook.xlsx.writeBuffer();
   zip.file(`${String(i+1).padStart(3,'0')}_${exportFilename(`FACTURACION_${period}_${b.name}`)}.xlsx`,bytes);
   const ps=subSnap(b);if(ps?.registros.length){const pb=newStyledWorkbook();penAddSheets(pb,ps,[],null,groupNameForPDV,true);zip.file(`${String(i+1).padStart(3,'0')}_${exportFilename(`PENALIDADES_${period}_${b.name}`)}.xlsx`,await pb.xlsx.writeBuffer());}
  }
  batchExportStatus('Comprimiendo ZIP…');
  const blob=await zip.generateAsync({type:'blob',compression:'STORE'});
  if(!Cloud.admin()||selectedPeriod()!==period)throw Error('Se cambió el periodo o la sesión; se canceló la exportación.');
  downloadExportBlob(blob,`FACTURACION_${period}_${kind==='pdv'?'PDV_FILTRADOS':allGroups?'TODAS_AGRUPACIONES':'AGRUPACIONES_FILTRADAS'}.zip`);
  batchExportStatus(`ZIP generado: ${entries.length} Excel · ${fnum(details.length,0)} guías.`);
 }catch(e){batchExportStatus('Error de exportación: '+e.message,true);notify(e.message,true);console.error(e);}finally{batchExportBusy=false;buttons.forEach(b=>b.disabled=false);}
}
function buildExportWorkbook(summary,details,settings,stats,ctx={}){
 const newBase=ctx.base??M.num($('simHours').value);if(newBase==null||newBase<=0)throw Error('Ingresa un umbral de simulación válido y mayor que cero antes de exportar.');
 const getApproval=ctx.approvals?g=>ctx.approvals.get(g.key)||null:approvalFor;
 const groupName=ctx.groupNames?pdv=>ctx.groupNames.get(pdv)||'SIN GRUPO':groupNameForPDV;
 const base=newBase,rule=settings.rule||initialConfig().rule;
 const simGroups=new Map();let totalSim=0,totalDiff=0;
 const rSim=new Map();
 for(const r of details){
  if(r.neto==null)continue;
  const sim=M.simulatedNet(r,base,rule);
  const diff=thresholdDifference(r,sim),k=exportIncidenceKey(r);
  let a=simGroups.get(k);if(!a){a={simNet:0,diffNet:0};simGroups.set(k,a);}
  a.simNet=sumComparison(a.simNet,sim);a.diffNet=sumComparison(a.diffNet,diff);
  totalSim=sumComparison(totalSim,sim);totalDiff=sumComparison(totalDiff,diff);
  rSim.set(r,{sim,diff});
 }
 const incidenceExport=exportIncidenceData(details);
 const simLabel=`NETO SIMULACION ${fnum(base,2)} H SIN INCIDENCIAS S/`,diffLabel=`DIFERENCIA VS ${fnum(base,2)} H SIN INCIDENCIAS S/`;
 const resHeaders=['DEPARTAMENTO','PROVINCIA','DISTRITO','PDV','OK','OK POR','OK FECHA','GUIAS','PROMEDIO LOGRADO H','MEJOR PDV','MEJOR TIEMPO H','UMBRAL H','CONSOLIDACION H','RETRASLADO H','TIEMPO ADICIONAL H','NECESARIO DESPACHO H','TIEMPO ESTABLECIDO H','UMBRAL ESTABLECIDO H','ORIGEN BASE','BRUTO S/','DESCUENTOS S/',simLabel,diffLabel,'GUIAS AFECTADAS','NETO SIN INCIDENCIA S/','COMPENSACION S/','NETO FINAL S/','OBSERVACIONES'];
 const drHeaders=['GUIA','PDV','DEPARTAMENTO','PROVINCIA','DISTRITO','DIA REPARTO','TIEMPO LOGRADO H','TIEMPO ESTABLECIDO H','UMBRAL ESTABLECIDO H','EXCESO H','TARIFA S/','TIPO TARIFA','REDUCCION %','PAGO %','DESCUENTO S/',simLabel,diffLabel,'NETO S/','ESTADO','FECHA HORA RECEPCION','FECHA HORA ENTREGA','HORAS INCIDENCIA','UMBRAL AJUSTADO','COMPENSACION INCIDENCIA S/','EVENTOS ID'];
 const summaryRows=[resHeaders,...summary.map(g=>{const sim=simGroups.get(exportIncidenceKey(g))||{simNet:0,diffNet:0};return[g.dept,g.prov,g.dist,g.pdv,getApproval(g)?'SI':'NO',getApproval(g)?.aprobado_por||'',getApproval(g)?.aprobado_en||'',g.count,g.promedio,g.bestPDV,g.bestHours,g.umbral,g.consolidacion,g.retraslado,g.adicional,g.necesario,g.establecido,g.umbralEst,g.origen,g.gross,g.discount,sim.simNet,sim.diffNet,...incidenceValues(incidenceExport.groups.get(exportIncidenceKey(g))),g.net,g.observaciones];})];
 const pdvRows=summarizeByPDV(summary,simGroups,getApproval,incidenceExport.groups);
 const pdvHeaders=['AGRUPACION','PDV','DISTRITOS CUBIERTOS','GUIAS','PROMEDIO LOGRADO H','FILAS CON OK','GUIAS SIN CALCULO','BRUTO S/','DESCUENTOS S/',simLabel,diffLabel,'GUIAS AFECTADAS','NETO SIN INCIDENCIA S/','COMPENSACION S/','NETO FINAL S/'];
 const pdvSheet=[pdvHeaders,...pdvRows.map(g=>[groupName(g.pdv),g.pdv,g.distritos,g.guias,g.promedio,g.ok,g.pending,g.bruto,g.descuentos,g.simNet,g.diffNet,...incidenceValues(g),g.neto])];
 if(pdvRows.length){pdvSheet.push(['TOTAL FILTRADO','',pdvRows.reduce((a,g)=>a+g.distritos,0),details.length,details.length?details.reduce((a,r)=>a+(Number(r.horas)||0),0)/details.length:null,pdvRows.reduce((a,g)=>a+g.ok,0),pdvRows.reduce((a,g)=>a+g.pending,0),M.money(pdvRows.reduce((a,g)=>a+g.bruto,0)),M.money(pdvRows.reduce((a,g)=>a+g.descuentos,0)),totalSim,totalDiff,...incidenceValues(incidenceExport.total),M.money(pdvRows.reduce((a,g)=>a+g.neto,0))]);}
 const groupSheet=[['AGRUPACION','PDV INCLUIDOS','DISTRITOS (COBERTURAS)','GUIAS','PROMEDIO LOGRADO H','FILAS CON OK','SIN CALCULO','BRUTO S/','DESCUENTOS S/',simLabel,diffLabel,'GUIAS AFECTADAS','NETO SIN INCIDENCIA S/','COMPENSACION S/','NETO FINAL S/']];
 for(const g of groupedPDVRows(pdvRows,ctx.membership,ctx.groups)){
   const members=g.rows,agg=aggregatePDVRows(members);
   groupSheet.push([g.name,members.map(x=>x.pdv).join(', '),agg.distritos,agg.guias,agg.promedio,agg.ok,agg.pending,agg.bruto,agg.descuentos,agg.simNet,agg.diffNet,...incidenceValues(agg),agg.neto]);
 }
 if(pdvRows.length){const agg=aggregatePDVRows(pdvRows);groupSheet.push(['TOTAL FILTRADO','',agg.distritos,agg.guias,agg.promedio,agg.ok,agg.pending,agg.bruto,agg.descuentos,totalSim,totalDiff,...incidenceValues(incidenceExport.total),agg.neto]);}
 const detailRows=[drHeaders,...details.map(r=>{const sim=rSim.get(r);return[r.guia,r.pdv,r.dept,r.prov,r.dist,r.fecha,r.horas,r.establecido,r.umbralEst,r.exceso,r.tarifa,r.tarifaTipo,r.reduccion,r.pagoPct,r.descuento,sim?.sim??null,sim?.diff??null,r.neto,r.ceroMax?'CERO POR EXCESO':r.estado,r.recepcionAt||'',r.entregaAt||'',r.incidenciaHoras||0,r.umbralAjustado,r.incidenciaCompensacion,(r.incidenciaEventos||[]).map(e=>e.id).join(' | ')];})];
 // El total se obtiene de las mismas guías exportadas, no de resúmenes fuera del filtro.
 if(summary.length){summaryRows.push(['TOTAL FILTRADO','','','','','','',details.length,'','','','','','','','','','','',
  M.money(details.reduce((x,r)=>x+(r.neto==null?0:(r.tarifa??0)),0)),M.money(details.reduce((x,r)=>x+(r.descuento??0),0)),totalSim,totalDiff,...incidenceValues(incidenceExport.total),M.money(details.reduce((x,r)=>x+(r.neto??0),0)),'']);}
 const incRows=[['GUIA','PDV','DEPARTAMENTO','PROVINCIA','DISTRITO','RECEPCION (UTC ISO)','ENTREGA (UTC ISO)','UMBRAL ORIGINAL H','HORAS RECONOCIDAS','UMBRAL AJUSTADO H','NETO SIN EVENTO S/','NETO CON EVENTO S/','COMPENSACION S/','ESTADO FECHAS','ID EVENTOS']];
 for(const r of details){if(r.incidenciaHoras>0||r.incidenciaEstado==='SIN_FECHAS')incRows.push([r.guia,r.pdv,r.dept,r.prov,r.dist,r.recepcionAt||'',r.entregaAt||'',r.umbralEst,r.incidenciaHoras||0,r.umbralAjustado,r.netoSinIncidencia,r.neto,r.incidenciaCompensacion,r.incidenciaEstado,(r.incidenciaEventos||[]).map(e=>e.id).join(' | ')]);}
 const tarifRows=[['PDV','MODALIDAD','TARIFA ESTANDAR S/','DEPARTAMENTO/PROVINCIA/DISTRITO','TARIFA ZONAL S/']];
 for(const [pdv,t] of Object.entries(settings.tariffs||{})){tarifRows.push([pdv,t.mode,t.standard,'','']);for(const [key,value] of Object.entries(t.zones||{}))tarifRows.push([pdv,t.mode,t.standard,key.replaceAll('|',' / '),value]);}
 const ruleRows=[['PARAMETRO','VALOR'],['Periodo',settings.period||selectedPeriod()],['Periodo referencia',settings.refPeriod||selectedPeriod()],['Porcentaje reducción (%)',rule.rate],['Horas por bloque',rule.step],['Exceso máximo permitido (h)',rule.maxExcess],['Mínimo guías mejor PDV',settings.minGuides],['Umbral simulado (h)',base],['Neto simulado del Excel (S/)',totalSim],['Diferencia neto sin incidencia - simulado (S/)',totalDiff],['Guías fuente',stats?.valid||''],['Duplicados descartados',stats?.duplicates||0],['Conflictos entre PDV',stats?.pdvConflicts||0],['Guías de otros meses excluidas',stats?.excludedOtherMonths||0],['Filas inválidas',stats?.invalid||0],['Simulación','Sin horas de incidencia. Mismas tarifas y reglas; solo guías con neto real calculado. NO modifica liquidaciones ni parámetros guardados.'],['Diferencia vs simulación','Neto sin incidencia menos neto simulado: beneficio por umbral. Si faltan datos históricos, queda en blanco.'],['Guías con horas de incidencia',details.filter(r=>r.incidenciaHoras>0).length],['Compensación por incidencias S/',incidenceValues(incidenceExport.total)[2]],['Eventos aprobados',(settings.incidents||[]).length],['Regla exceso máximo','Pago 0% si horas excedentes > máximo (no >=)'],['Primera reducción','Inmediatamente al superar umbral; en cada frontera adicional, siguiente descuento']];
 const book=newStyledWorkbook();
 for(const [sheetName,data] of [['RESUMEN',summaryRows],['RESUMEN_PDV',pdvSheet],['RESUMEN_GRUPOS',groupSheet],['DETALLE',detailRows],['INCIDENCIAS',incRows],['TARIFAS',tarifRows],['REGLAS',ruleRows]])addStyledSheet(book,sheetName,data.map(row=>row.map(csvSafe)));
 return book;
}
async function exportData(summary,details,name,settings,stats,opts={}){const book=buildExportWorkbook(summary,details,settings,stats);if(Cloud.admin()&&settings.penaltyClose){let snap=await FP.snapshot(Cloud.create(),settings.penaltyClose.period,opts.full?null:new Set(details.map(r=>M.normalizePDV(r.pdv))));if(Date.parse(snap.cerrado_en)!==Date.parse(settings.penaltyClose.closedAt))throw Error('El cierre de penalidades no coincide con el histórico.');if(!opts.full)snap=FP.scoped(snap,new Set(details.map(r=>M.normalizePDV(r.pdv))));penAddSheets(book,snap,details,opts.full?FP.counts(details):opts.counts||new Map());}await downloadStyledWorkbook(book,name);}

async function exportCurrent(){
 if(!Cloud.admin())return notify('Acción restringida.',true);if(!incidenciasReady||periodLoading)return notify('Verifica el calendario antes de exportar importes.',true);if(batchExportBusy)return;applyFilters();
 if(!view.details.length){notify('No hay información que exportar.',true);return;}
 const buttons=['btnExport','btnZipPDVs','btnExportGroups'].map($);batchExportBusy=true;buttons.forEach(b=>b.disabled=true);
 try{const details=view.details,summary=view.summary,period=selectedPeriod(),configSnapshot=structuredClone({...config,period,refPeriod:$('refPeriod').value});
  const name=`FACTURACION_${period}_${selectedPDVs.size?Array.from(selectedPDVs).join('_'):'SELECCION'}`;
  setStatus(`Generando Excel de ${fnum(details.length,0)} guías filtradas…`);
  const fullCounts=FP.counts(result?.details||[]),allScope=!selectedPDVs.size&&!['fDept','fProv','fDist','fSearch','fEstado','pdvGroupFilter',...summaryFilterIds].some(id=>$(id).value)&&details.length===result?.details.length;const snap=await penExportSnapshot(period,penScope(details,allScope));if(period!==selectedPeriod()||!Cloud.admin())throw Error('Cambió el periodo o sesión.');const book=buildExportWorkbook(summary,details,configSnapshot,sourceStats);penAddSheets(book,snap,details,fullCounts);const bytes=await book.xlsx.writeBuffer();
  if(!Cloud.admin()||selectedPeriod()!==period)throw Error('Se cambió el periodo o la sesión; se canceló la exportación.');
  downloadExportBlob(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),exportFilename(name)+'.xlsx');
  setStatus(`Excel generado: ${fnum(details.length,0)} guías del filtro actual.`);
 }catch(e){setStatus('Error de exportación: '+e.message);notify(e.message,true);}finally{batchExportBusy=false;buttons.forEach(b=>b.disabled=false);}
}
async function closePeriod(){
 if(!Cloud.admin())return notify('Solo administrador puede cerrar liquidaciones.',true);
 if(importing||periodLoading||penBusy)return notify('Espera a que se complete la carga del periodo y los vínculos.',true);
 if(!incidenciasReady)return notify('Verifica la sincronización del calendario antes de cerrar.',true);
 // Consultar otra vez justo antes del cierre: nunca publicar con eventos desactualizados.
 const closingPeriod=selectedPeriod(),closingConfig=config,closingRequest=incidenceRequest;
 let latestEvents;
 try{latestEvents=await Cloud.loadApprovedIncidents();}
 catch(e){incidenciasReady=false;incidenciasError=e.message;renderIncidenceSummary();renderCloseStatus();return notify('No se pudo validar Calendario antes del cierre: '+e.message,true);}
 if(closingPeriod!==selectedPeriod()||closingConfig!==config||closingRequest!==incidenceRequest||!incidenciasReady)return notify('El periodo o calendario cambió durante la validación. Reintenta.',true);
 const revisionKey=a=>(a||[]).map(x=>x.id+':'+x.revision).sort().join('|');
 if(revisionKey(latestEvents)!==revisionKey(config.incidents)){
   config.incidents=latestEvents;await calculate();
   return notify('Los eventos aprobados cambiaron. Recalculé los importes; revisa los resultados y vuelve a cerrar.',true);
 }

 if(result?.totals?.incidenciaSinFechas)return notify('Faltan fechas exactas en '+result.totals.incidenciaSinFechas+' guías vinculadas a PDV con eventos; no se puede cerrar.',true);
 if(!result||!result.details.length)return;
 const total=result.totals;
 let penaltyClose;try{penaltyClose=await FP.control(Cloud.create(),closingPeriod);if(penaltyClose.periodos.length&&!penaltyClose.cerrado_en)throw Error('Congela primero las penalidades vinculadas.');if(penaltyClose.periodos.length&&!penaltyClose.autorizado)throw Error('No tienes permiso de Penalidades.');}catch(e){return notify('No se pudo validar los vínculos: '+e.message,true);}
 if(closingPeriod!==selectedPeriod()||closingConfig!==config||!Cloud.admin())return notify('Cambió el periodo o sesión.',true);
 if(total.pendientes){notify('Hay '+total.pendientes+' guías sin tiempo base o tarifa. No se puede finalizar.',true);return;}
 if(sourceStats?.pdvConflicts>0){notify('Corrige los conflictos de guías asignadas a varios PDV.',true);return;}
 const list=await Cloud.listSettlements(),version=list.filter(x=>x.periodo===selectedPeriod()).reduce((n,x)=>Math.max(n,x.version),0)+1;
 if(!confirm(`¿PUBLICAR CIERRE ${selectedPeriod()} (versión estimada ${version}) con ${total.guias} guías y NETO ${money(total.neto)}?

La publicación comparte datos SOLO con usuarios y PDV autorizados. Un cierre finalizado no se puede modificar.`))return;
 const payload={period:selectedPeriod(),config:structuredClone({...config,period:selectedPeriod(),refPeriod:$('refPeriod').value,penaltyClose:penaltyClose.cerrado_en?{period:closingPeriod,closedAt:penaltyClose.cerrado_en,periods:penaltyClose.periodos}:null}),
  stats:structuredClone(sourceStats||{}),summary:result.summary.map(g=>({...g,revisionOk:!!approvalFor(g),revisionPor:approvalFor(g)?.aprobado_por||null,revisionEn:approvalFor(g)?.aprobado_en||null})),details:result.details,
  totals:structuredClone(total),source:'Excel local de guías'};
 $('btnClose').disabled=true;
 try{
  setStatus('Publicando cierre en Supabase…');
  const published=await Cloud.publish(payload,(done,all,kind)=>setStatus(`Publicando ${kind}: ${fnum(done,0)} / ${fnum(all,0)}…`));
  setStatus(`Liquidación ${published.period} V${published.version} finalizada y compartida.`);
  notify('Cierre V'+published.version+' publicado correctamente.');
  await refreshPublishedList();await renderHistory();
 }catch(e){setStatus('Error al publicar cierre: '+e.message);notify(e.message,true);}
 finally{renderCloseStatus();}
}
async function renderHistory(){
 if(!Cloud.admin())return;
 try{
  const list=await Cloud.listSettlements();
  const local=(await getAll('snapshots')).sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
  const published=list.length?list.map(x=>`<div class="history-card"><div><b>${safe(x.periodo)} · V${x.version} · FINALIZADO</b><small>${safe(new Date(x.finalizado_en||x.creado_en).toLocaleString('es-PE'))} · Histórico inmutable en Supabase</small></div><button class="btn-mini" data-export-snapshot="${safe(x.id)}">Excel histórico</button></div>`).join(''):'<p class="empty">Todavía no hay liquidaciones finalizadas en Supabase.</p>';
  const old=local.length?'<h3>Cierres anteriores guardados solo en este navegador (V1)</h3>'+local.map(x=>`<div class="history-card"><div><b>${safe(x.period)} · ${safe(x.id)}</b><small>${safe(x.createdAt)} · ${fnum(x.totals?.guias,0)} guías · ${money(x.totals?.neto)} · todavía NO compartido</small></div><button class="btn-mini" data-publish-local="${safe(x.id)}">Publicar en Supabase</button></div>`).join(''):'';
  $('historyList').innerHTML=published+old;
 }catch(e){$('historyList').textContent='Error consultando cierres: '+e.message;}
}
async function exportSnapshot(id){
 if(!Cloud.admin())return notify('Solo administrador puede exportar historiales completos.',true);
 try{
  setStatus('Preparando versión finalizada…');
  const list=await Cloud.listSettlements(),item=list.find(x=>x.id===id);
  if(!item)throw Error('Liquidación no encontrada.');
  const [summary,details,privateData]=await Promise.all([
   Cloud.readSummary(id),Cloud.readAllDetails(id,{},(n,total)=>setStatus(`Leyendo ${fnum(n,0)} / ${fnum(total,0)} guías…`)),Cloud.readPrivate(id)
  ]);
  await exportData(summary,details,`FACTURACION_FINALIZADA_${item.periodo}_V${item.version}`,
   privateData.configuracion,privateData.estadisticas,{full:true});
  setStatus('Histórico exportado: '+item.periodo+' V'+item.version);
 }catch(e){notify('Error exportando historial: '+e.message,true);}
}
async function migrateV1Config(){
 if(!Cloud.admin())return;
 const saved=(await get('kv','settings'))?.value;
 if(!saved)return notify('No se encontraron configuraciones locales guardadas por Facturación V1.',true);
 const period=selectedPeriod();
 const tariffs=Object.entries(saved.tariffs||{}),times=Object.entries(saved.times||{}).filter(([k])=>k.startsWith(period+'|'));
 if(!confirm(`¿Importar al periodo ${period} las reglas locales, ${tariffs.length} tarifas y ${times.length} tiempos V1?\n\nSi ya existen registros compartidos para el periodo, se reemplazarán únicamente las claves coincidentes. Las liquidaciones FINALIZADAS no cambian.`))return;
 try{
  const rule={...initialConfig().rule,...(saved.rule||{})};
  await Cloud.saveRules(period,rule,saved.minGuides||10,period);
  for(const [pdv,val] of tariffs)await Cloud.saveTariff(period,pdv,val);
  for(const [key,val] of times){const tokens=key.split('|');
   if(tokens.length!==5)throw Error('Clave de tiempo antiguo inválida: '+key);
   await Cloud.saveTime(period,{key,dept:tokens[1],prov:tokens[2],dist:tokens[3],pdv:tokens[4]},val);
  }
  await loadPeriod();notify('Configuración V1 importada al periodo '+period+' en Supabase.');
 }catch(e){notify('Error migrando configuración local: '+e.message,true);}
}
async function publishOldSnapshot(id){
 if(!Cloud.admin())return;
 const snap=await get('snapshots',id);if(!snap)return notify('Cierre local no encontrado.',true);
 if(!confirm(`¿Publicar copia de la liquidación local ${id} en Supabase?\nSe creará una NUEVA versión finalizada con los importes y reglas que ya estaban congelados en V1.`))return;
 try{
  const published=await Cloud.publish({...snap,source:'Migración local V1 · '+id},
   (n,total,kind)=>setStatus(`Migrando ${kind}: ${fnum(n,0)} / ${fnum(total,0)}…`));
  notify(`Cierre local publicado como ${published.period} · V${published.version}.`);
  await refreshPublishedList();await renderHistory();
 }catch(e){notify('Error migrando cierre local: '+e.message,true);}
}
// Acceso multiusuario y liquidaciones publicadas. Todas las lecturas pasan por RLS.
async function refreshPublishedList(){
 if(!Cloud.profile())return;
 try{
  const prior=$('pubSettlement').value;
  publishedList=await Cloud.listSettlements();
  $('pubSettlement').innerHTML=publishedList.length?publishedList.map(x=>
    `<option value="${safe(x.id)}">${safe(x.periodo)} · V${x.version} · ${safe(new Date(x.finalizado_en||x.creado_en).toLocaleDateString('es-PE'))}</option>`
  ).join(''):'<option value="">Sin cierres publicados para tu acceso</option>';
  $('pubSettlement').value=publishedList.some(x=>x.id===prior)?prior:publishedList[0]?.id||'';
  await loadPublished();
 }catch(e){$('publishedStatus').textContent='Error consultando liquidaciones: '+e.message;notify(e.message,true);}
}
async function loadPublished(){
 const id=$('pubSettlement').value;
 publishedCurrent=publishedList.find(x=>x.id===id)||null;
 pubPage=0;pubCount=0;
 if(!publishedCurrent){
  publishedSummary=[];$('pubPDV').innerHTML='<option value="">Todos los autorizados</option>';
  renderPublishedSummary();$('pubDetailBody').innerHTML='<tr><td colspan="10" class="empty">No hay cierres autorizados.</td></tr>';
  $('pubPage').textContent='—';$('publishedStatus').textContent='No hay liquidaciones publicadas disponibles.';return;
 }
 try{
  publishedSummary=await Cloud.readSummary(id);
  const options=[...new Set(publishedSummary.map(x=>x.pdv))].sort();
  $('pubPDV').innerHTML='<option value="">Todos los autorizados</option>'+
    options.map(x=>`<option value="${safe(x)}">${safe(x)}</option>`).join('');
  $('pubSearch').value='';
  renderPublishedSummary();await loadPublishedPage();
 }catch(e){notify('Error leyendo liquidación: '+e.message,true);$('publishedStatus').textContent=e.message;}
}
function filteredPublishedSummary(){
 const pdv=$('pubPDV').value;
 return publishedSummary.filter(x=>!pdv||x.pdv===pdv);
}
function renderPublishedSummary(){
 const list=filteredPublishedSummary();
 let guias=0,bruto=0,off=0,net=0;
 for(const g of list){guias+=Number(g.count)||0;bruto+=Number(g.gross)||0;off+=Number(g.discount)||0;net+=Number(g.net)||0;}
 $('pubGuides').textContent=fnum(guias,0);$('pubGross').textContent=money(bruto);
 $('pubOff').textContent=money(off);$('pubNet').textContent=money(net);
 $('pubSummaryBody').innerHTML=list.length?list.slice(0,500).map(g=>`<tr>
  <td>${safe(g.dept)}</td><td>${safe(g.prov)}</td><td>${safe(g.dist)}</td>
  <td><b>${safe(g.pdv)}</b></td><td>${fnum(g.count,0)}</td><td>${th(g.promedio)}</td>
  <td>${safe(g.bestPDV)}</td><td>${th(g.establecido)}</td><td>${th(g.umbralEst)}</td>
  <td>${money(g.gross)}</td><td>${money(g.discount)}</td><td class="amount">${money(g.net)}</td>
 </tr>`).join(''):'<tr><td colspan="12" class="empty">Sin distritos autorizados en este cierre.</td></tr>';
 $('publishedStatus').textContent=`${fnum(guias,0)} guías en ${fnum(list.length,0)} filas autorizadas${list.length>500?' (se muestran las primeras 500; el Excel contiene todas)':''}. La búsqueda de guía se aplica al detalle, no al resumen.`;
}
async function loadPublishedPage(){
 if(!publishedCurrent||pubBusy)return;
 pubBusy=true;
 try{
  const {rows:items,count}=await Cloud.readDetails(publishedCurrent.id,{
    pdv:$('pubPDV').value,guia:$('pubSearch').value.trim().toUpperCase(),offset:pubPage*100,limit:100
  });
  pubCount=count??items.length;
  $('pubDetailBody').innerHTML=items.length?items.map(r=>`<tr>
   <td><b>${safe(r.guia)}</b></td><td>${safe(r.pdv)}</td><td>${safe(r.dist)}</td>
   <td>${safe(r.fecha)}</td><td>${th(r.horas)}</td><td>${th(r.umbralEst)}</td><td>${th(r.exceso)}</td>
   <td>${money(r.tarifa)}</td><td class="${r.reduccion>0?'bad':''}">${fnum(r.reduccion)}%</td>
   <td class="amount">${money(r.neto)}</td></tr>`).join(''):
   '<tr><td colspan="10" class="empty">No hay guías con estos filtros.</td></tr>';
  $('pubPage').textContent=`Página ${pubPage+1} · ${fnum(pubCount,0)} guías`;
  $('pubPrev').disabled=pubPage===0;$('pubNext').disabled=(pubPage+1)*100>=pubCount;
 }catch(e){notify('Error leyendo detalle publicado: '+e.message,true);}finally{pubBusy=false;}
}
async function exportPublished(){
 if(!publishedCurrent)return notify('No hay liquidación seleccionada.',true);
 const btn=$('btnExportPublished');btn.disabled=true;
 try{
  const pdv=$('pubPDV').value,guia=$('pubSearch').value.trim().toUpperCase();
  let summary=filteredPublishedSummary();
  const details=await Cloud.readAllDetails(publishedCurrent.id,{pdv,guia},(n,t)=>{
   $('publishedStatus').textContent=`Preparando Excel autorizado: ${fnum(n,0)} / ${fnum(t,0)} guías…`;
  });
  if(!details.length)throw Error('No hay guías que exportar.');
  if(guia){const byKey=new Map();for(const r of details){const k=exportIncidenceKey(r);let a=byKey.get(k);if(!a){a={count:0,timeSum:0,gross:0,discount:0,net:0,billable:0,excluded:0};byKey.set(k,a);}a.count++;a.timeSum+=Number(r.horas)||0;if(r.neto!=null){a.gross=M.money(a.gross+(Number(r.tarifa)||0));a.discount=M.money(a.discount+(Number(r.descuento)||0));a.net=M.money(a.net+Number(r.neto));a.billable++;}else a.excluded++;}summary=summary.filter(g=>byKey.has(exportIncidenceKey(g))).map(g=>{const a=byKey.get(exportIncidenceKey(g));return {...g,...a,promedio:a.timeSum/a.count};});}
  // Para roles limitados solo exportar datos de sus PDV, nunca configuraciones de otros.
  let settings={period:publishedCurrent.periodo,refPeriod:publishedCurrent.periodo,
    rule:publishedCurrent.regla_publica||initialConfig().rule,
    minGuides:publishedCurrent.minimo_guias||10,tariffs:{}};
  let stats={valid:details.length};
  if(Cloud.admin()){
   const priv=await Cloud.readPrivate(publishedCurrent.id);
   settings=priv.configuracion;stats=priv.estadisticas;
  }else{
   const seen=new Set();
   for(const r of details){if(seen.has(r.pdv))continue;seen.add(r.pdv);
    settings.tariffs[r.pdv]={mode:'SEGUN DETALLE HISTORICO',standard:null,zones:{}};
   }
  }
  await exportData(summary,details,`FACTURACION_PUBLICADA_${publishedCurrent.periodo}_V${publishedCurrent.version}_${pdv||'MIS_PDV'}`,
    settings,stats,{full:!pdv&&!guia,counts:guia?null:FP.counts(details)});
  renderPublishedSummary();notify('Excel publicado generado para los PDV autorizados.');
 }catch(e){notify('Error exportando: '+e.message,true);}
 finally{btn.disabled=false;}
}
async function loadMembers(){
 if(!Cloud.admin())return;
 const data=await Cloud.listMembers();
 $('membersBody').innerHTML=data.length?data.map(x=>`<tr><td>${safe(x.user_id)}</td>
  <td>${safe(x.rol)}</td><td>${safe((x.pdvs||[]).join(', '))}</td>
  <td>${x.activo?'Habilitado':'Deshabilitado'}</td>
  <td><button class="btn-mini" data-member="${safe(x.user_id)}">Editar</button></td></tr>`).join(''):
  '<tr><td colspan="5" class="empty">Solo existe el administrador inicial o aún no hay registros.</td></tr>';
 window.__factMembers=data;
}
async function updateMember(event){
 event.preventDefault();
 if(!Cloud.admin())return notify('Acción restringida.',true);
 const entry={user_id:$('memberUID').value,rol:$('memberRole').value,
  pdvs:$('memberPDVs').value.split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean),
  activo:$('memberActive').value==='true'};
 try{await Cloud.upsertMember(entry);notify('Acceso actualizado en Supabase.');await loadMembers();}
 catch(e){notify('No se pudo guardar acceso: '+e.message,true);}
}
function bindCloudEvents(){
 $('authForm').addEventListener('submit',async e=>{
  e.preventDefault();const btn=$('btnLoginCloud');btn.disabled=true;$('authStatus').textContent='Validando credenciales…';
  try{const p=await Cloud.login($('authUser').value,$('authPass').value);
   $('authPass').value='';$('authStatus').textContent='';await showApp(p);
  }catch(e){$('authStatus').textContent=e.message;notify('Acceso: '+e.message,true);}
  finally{btn.disabled=false;}
 });
 $('btnLogout').addEventListener('click',async()=>{try{await Cloud.logout();showAuth();}catch(e){notify(e.message,true);}});
 window.addEventListener('facturacion-sesion-cerrada',showAuth);
 $('btnRefreshPublished').addEventListener('click',refreshPublishedList);
 $('pubSettlement').addEventListener('change',loadPublished);
 $('pubPDV').addEventListener('change',async()=>{pubPage=0;renderPublishedSummary();await loadPublishedPage();});
 $('pubSearch').addEventListener('change',async()=>{pubPage=0;await loadPublishedPage();});
 $('pubPrev').addEventListener('click',async()=>{if(pubPage>0){pubPage--;await loadPublishedPage();}});
 $('pubNext').addEventListener('click',async()=>{if((pubPage+1)*100<pubCount){pubPage++;await loadPublishedPage();}});
 $('btnExportPublished').addEventListener('click',exportPublished);
 $('memberForm').addEventListener('submit',updateMember);
 $('membersBody').addEventListener('click',e=>{
  const b=e.target.closest('[data-member]');if(!b)return;
  const member=window.__factMembers?.find(x=>x.user_id===b.dataset.member);if(!member)return;
  $('memberUID').value=member.user_id;$('memberRole').value=member.rol;
  $('memberPDVs').value=(member.pdvs||[]).join(', ');$('memberActive').value=String(member.activo);
  $('memberUID').focus();
 });
 document.querySelector('[data-tab="accesos"]').addEventListener('click',async()=>{
  try{await loadMembers();}catch(e){notify('No se pudo listar accesos: '+e.message,true);}
 });
 document.querySelector('[data-tab="publicadas"]').addEventListener('click',refreshPublishedList);
}

function bindEvents(){document.querySelectorAll('[data-tab]').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===btn));document.querySelectorAll('.tab-panel').forEach(x=>x.classList.toggle('active',x.id===`tab-${btn.dataset.tab}`));if(btn.dataset.tab==='historico')renderHistory();}));
 $('period').addEventListener('change',async()=>{rememberWorkingState();try{await loadPeriod();}catch(err){syncStatus('No se pudo recuperar el periodo: '+err.message,true);notify(err.message,true);}});$('fileInput').addEventListener('change',e=>{const files=[...e.target.files];e.target.value='';openPeriodImport(files).catch(err=>notify(err.message,true));});$('btnAssignPeriod').addEventListener('click',()=>openPeriodImport().catch(err=>notify(err.message,true)));$('periodImportForm').addEventListener('submit',commitPeriodImport);$('periodImportCancel').addEventListener('click',finishPeriodDialog);$('periodImportDialog').addEventListener('cancel',e=>{e.preventDefault();finishPeriodDialog();});$('incFechasFile').addEventListener('change',async e=>{try{await importIncidenceDates(e.target.files?.[0]);}catch(err){notify('Fechas: '+err.message,true);}finally{e.target.value='';}});$('btnRefreshIncidents').addEventListener('click',()=>{if(!periodLoading)void refreshApprovedIncidents();});$('btnExport').addEventListener('click',exportCurrent);$('btnZipPDVs').addEventListener('click',()=>exportBatch('pdv'));$('btnExportGroups').addEventListener('click',()=>exportBatch('groups'));
 $('btnBackupDraft').addEventListener('click',()=>backupDraft().catch(e=>notify('Respaldo: '+e.message,true)));
 $('btnSaveCloudDraft').addEventListener('click',()=>saveCloudDraft());
 $('btnLoadCloudDraft').addEventListener('click',()=>restoreCloudDraft());
 $('backupFile').addEventListener('change',async e=>{try{await restoreDraft(e.target.files?.[0]);}catch(err){notify('Restauración: '+err.message,true);}finally{e.target.value='';}});
 $('simHours').addEventListener('input',()=>{
   const n=M.num($('simHours').value),invalid=n==null||n<=0;
   $('simHours').classList.toggle('is-invalid',invalid);
   $('simHours').setCustomValidity(invalid?'Ingresa una cantidad positiva de horas.':'');
   if(invalid){$('simTotals').textContent='Introduce un umbral válido mayor que cero.';return;}
   simulationHours=n;storeSetting(LAST_SIM_PREFIX,n);
   clearTimeout(simulationTimer);simulationTimer=setTimeout(refreshSimulation,140);
 });
 for(const id of ['fDept','fProv','fDist'])$(id).addEventListener('change',()=>{if(id==='fDept'){$('fProv').value='';$('fDist').value='';}if(id==='fProv')$('fDist').value='';populateGeoOptions();applyFilters();});$('fEstado').addEventListener('change',applyFilters);$('fSearch').addEventListener('input',()=>{clearTimeout(filterTimer);filterTimer=setTimeout(applyFilters,140)});$('btnClear').addEventListener('click',()=>{for(const id of ['fDept','fProv','fDist','fSearch','fEstado',...summaryFilterIds,'pdvGroupFilter'])$(id).value='';selectedPDVs.clear();renderPDVFilter();populateGeoOptions();applyFilters();});
 $('pdvSearch').addEventListener('input',filterPDVOptions);
 installFilterSearches();
 bindPDVGroupEvents();
 $('pdvSummaryBody').addEventListener('click',e=>{
   const rp=e.target.closest('[data-rp-pdv],[data-rp-group]');if(rp){void openResumenPDV(rp.dataset.rpPdv,rp.dataset.rpGroup);return;}
   const toggle=e.target.closest('[data-group-toggle]');if(toggle){const id=toggle.dataset.groupToggle;collapsedGroups.has(id)?collapsedGroups.delete(id):collapsedGroups.add(id);renderPDVSummary();return;}
   const drillGroup=e.target.closest('[data-group-drill]');if(drillGroup){$('pdvGroupFilter').value=drillGroup.dataset.groupDrill;selectedPDVs.clear();renderPDVFilter();applyFilters();$('summaryTableShell').scrollIntoView({behavior:'smooth',block:'start'});return;}
   const b=e.target.closest('[data-pdv-drill]');if(!b)return;selectedPDVs=new Set([b.dataset.pdvDrill]);renderPDVFilter();applyFilters();$('summaryTableShell').scrollIntoView({behavior:'smooth',block:'start'});
 });
 $('pdvChecks').addEventListener('change',e=>{if(!e.target.matches('input'))return;if(e.target.hasAttribute('data-pdv-all'))selectedPDVs.clear();else{const p=e.target.dataset.pdv;if(e.target.checked)selectedPDVs.add(p);else selectedPDVs.delete(p);}renderPDVFilter();applyFilters();});
 for(const id of summaryFilterIds)$(id).addEventListener('change',applyFilters);
 $('btnClearSummary').addEventListener('click',()=>{for(const id of summaryFilterIds)$(id).value='';applyFilters();});
 $('summaryBody').addEventListener('change',e=>{const sel=e.target.closest('[data-select-summary]');if(sel){if(sel.checked)selectedSummaryKeys.add(sel.dataset.selectSummary);else selectedSummaryKeys.delete(sel.dataset.selectSummary);updateSummarySelectionUI();return;}const box=e.target.closest('[data-review]');if(box)toggleReview(box.dataset.review,box.checked,box);});
 $('summarySelectPage').addEventListener('change',e=>{for(const row of pageSummaryRows()){if(e.target.checked)selectedSummaryKeys.add(row.key);else selectedSummaryKeys.delete(row.key);}updateSummarySelectionUI();});
 $('btnSelectSummaryPage').addEventListener('click',()=>{for(const row of pageSummaryRows())selectedSummaryKeys.add(row.key);updateSummarySelectionUI();});
 $('btnSelectSummaryFiltered').addEventListener('click',()=>{for(const row of view.summary)selectedSummaryKeys.add(row.key);updateSummarySelectionUI();});
 $('btnClearSummarySelection').addEventListener('click',()=>{selectedSummaryKeys.clear();updateSummarySelectionUI();});
 $('btnBulkTime').addEventListener('click',openBulkTime);
 $('btnExpandSummary').addEventListener('click',toggleExpandedSummary);
 $('btnCompactSummary').addEventListener('click',toggleCompactSummary);
 for(const [,applyId,inputId] of BULK_TIME_FIELDS)$(applyId).addEventListener('change',()=>{$(inputId).disabled=!$(applyId).checked;if($(applyId).checked)$(inputId).focus();});
 $('bulkTimeForm').addEventListener('submit',saveBulkTime);
 $('bulkTimeDialog').addEventListener('cancel',e=>{if(bulkSaving)e.preventDefault();});
 $('sumPrev').addEventListener('click' ,()=>{sumPage=Math.max(0,sumPage-1);renderSummary();});$('sumNext').addEventListener('click',()=>{sumPage++;renderSummary();});$('detPrev').addEventListener('click',()=>{detPage=Math.max(0,detPage-1);renderDetail();});$('detNext').addEventListener('click',()=>{detPage++;renderDetail();});
 $('summaryBody').addEventListener('click',e=>{const b=e.target.closest('[data-time]');if(b)openTime(b.dataset.time);});$('tariffBody').addEventListener('click',e=>{const b=e.target.closest('[data-tariff]');if(b)openTariff(b.dataset.tariff);});$('tMode').addEventListener('change',toggleZones);
 for(const id of ['zSearchDept','zSearchProv','zSearchDist'])$(id).addEventListener('input',()=>{clearTimeout(zoneSearchTimer);zoneSearchTimer=setTimeout(renderTariffFacets,90);});
 $('zClearSearch').addEventListener('click',()=>{for(const facet of Object.keys(selectedTariffFacets)){selectedTariffFacets[facet].clear();$(ZFACETS[facet].search).value='';}updateTariffFacetFilters();});
 for(const facet of Object.keys(selectedTariffFacets)){
  const list=$(ZFACETS[facet].list);
  list.addEventListener('change',e=>{const cb=e.target.closest('[data-tariff-facet-key]');if(!cb)return;const key=cb.dataset.tariffFacetKey;cb.checked?selectedTariffFacets[facet].add(key):selectedTariffFacets[facet].delete(key);updateTariffFacetFilters();});
 }
 $('tariffDialog').addEventListener('click',e=>{
  const all=e.target.closest('[data-facet-all]'),clear=e.target.closest('[data-facet-clear]');
  if(all){const facet=all.dataset.facetAll;for(const opt of tariffFacetOptions(facet))selectedTariffFacets[facet].add(opt.value);updateTariffFacetFilters();}
  if(clear){const facet=clear.dataset.facetClear;selectedTariffFacets[facet].clear();updateTariffFacetFilters();}
 });
 $('zSelectVisible').addEventListener('change',e=>{
  const visible=filteredTariffDistricts().slice(0,300);
  for(const row of visible)e.target.checked?selectedTariffDistricts.add(row.key):selectedTariffDistricts.delete(row.key);
  renderTariffDistricts();
 });
 $('zSelectFiltered').addEventListener('click',()=>{for(const r of filteredTariffDistricts())selectedTariffDistricts.add(r.key);renderTariffDistricts();});
 $('zClearSelected').addEventListener('click',()=>{selectedTariffDistricts.clear();renderTariffDistricts();});
 $('zApplyBatch').addEventListener('click',()=>applyTariffBatch(false));
 $('zRemoveBatch').addEventListener('click',()=>applyTariffBatch(true));
 $('zoneRates').addEventListener('change',e=>{const box=e.target.closest('[data-zone-select]');if(!box)return;if(box.checked)selectedTariffDistricts.add(box.dataset.zoneSelect);else selectedTariffDistricts.delete(box.dataset.zoneSelect);renderTariffDistricts();});
 $('zoneRates').addEventListener('input',e=>{const input=e.target.closest('[data-zone-key]');if(input)zoneRateDraft.set(input.dataset.zoneKey,input.value);});
 $('timeForm').addEventListener('submit',e=>saveDialog(e,'timeDialog',saveTime,'timeSaveStatus'));
 $('tariffForm').addEventListener('submit',e=>saveDialog(e,'tariffDialog',saveTariff,'tariffSaveStatus'));
 $('tariffBulkFile').addEventListener('change',async e=>{const file=e.target.files?.[0];try{await previewTariffsFile(file);}finally{e.target.value='';}});
 $('btnExportBulkTariffs').addEventListener('click',downloadTariffsBulk);
 $('btnConfirmTariffImport').addEventListener('click',saveTariffImport);
 $('btnTariffImportIssues').addEventListener('click',downloadTariffIssues);
 for(const id of ['tariffImportCancel','tariffImportX'])$(id).addEventListener('click',()=>{if(!tariffImportSaving)$('tariffImportDialog').close();});
 $('tariffImportDialog').addEventListener('cancel',e=>{if(tariffImportSaving)e.preventDefault();});

 $('btnSaveRules').addEventListener('click',async e=>{const btn=e.currentTarget,status=$('rulesSaveStatus');btn.disabled=true;status.classList.remove('is-error');status.textContent='Guardando reglas en Supabase…';try{await saveRules();status.textContent='Reglas guardadas en Supabase.';}catch(err){status.classList.add('is-error');status.textContent='No se guardaron: '+err.message;syncStatus('Error al guardar reglas: '+err.message,true);notify(err.message,true);}finally{btn.disabled=false;}});$('refPeriod').addEventListener('change',calculate);$('btnClose').addEventListener('click',closePeriod);$('historyList').addEventListener('click',e=>{
  const b=e.target.closest('[data-export-snapshot]');if(b)exportSnapshot(b.dataset.exportSnapshot);
  const old=e.target.closest('[data-publish-local]');if(old)publishOldSnapshot(old.dataset.publishLocal);
 });
 $('btnMigrateConfig').addEventListener('click',migrateV1Config);
 $('btnRefreshConfig').addEventListener('click',loadPeriod);}
function showAuth(){
 penReset();
 ++incidenceRequest;incidenciasReady=false;const refresh=$('btnRefreshIncidents');if(refresh)refresh.disabled=false;
 selectedGroupPDVs.clear();pdvGroups=[];pdvGroupMembership.clear();collapsedGroups.clear();
 $('authPanel').hidden=false;$('appRoot').hidden=true;$('btnLogout').hidden=true;
 $('sessionLabel').textContent='SUPABASE AUTH · SIN SESIÓN';
}
async function showApp(profile){
 $('authPanel').hidden=true;$('appRoot').hidden=false;$('btnLogout').hidden=false;
 $('sessionLabel').textContent=`${profile.rol} · ${Cloud.user()?.email||''}`;
 for(const element of document.querySelectorAll('[data-admin-only]'))element.hidden=!Cloud.admin();
 for(const tab of document.querySelectorAll('[data-tab]'))tab.classList.remove('active');
 for(const panel of document.querySelectorAll('.tab-panel'))panel.classList.remove('active');
 const tabName=Cloud.admin()?'resumen':'publicadas';
 document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');
 $(`tab-${tabName}`).classList.add('active');
 if(Cloud.admin()){selectedGroupPDVs.clear();collapsedGroups.clear();await restoreWorkingState();await loadPDVGroups();await loadPeriod();}
 await refreshPublishedList();
 if(Cloud.admin())await renderHistory();
}
async function initialize(){
 showAuth();
 try{
  if(!('indexedDB'in window))throw Error('Tu navegador no tiene IndexedDB habilitado.');
  db=await openDB();dbReady=true;config=initialConfig();
  $('period').value=todayMonth();
  bindEvents();bindCloudEvents();bindPenaltyEvents();bindResumenPDV();
  const p=await Cloud.restore();
  if(p)await showApp(p);
  else $('authStatus').textContent='Inicia sesión con tu cuenta existente. Debes tener acceso al módulo Facturación.';
 }catch(e){$('authStatus').textContent=e.message;notify('Inicialización: '+e.message,true);console.error(e);}
}

const FP=window.FacturacionPenalidades;
let penLoaded=null,penBusy=false,penGeneration=0,penError='',penDetailGeneration=0;
function penReset(){resetResumenPDV();++penGeneration;++penDetailGeneration;penLoaded=null;penError='';penBusy=false;if($('factPenDialog')?.open)$('factPenDialog').close();if($('factPenBody'))renderPenaltyPanel();}
function penStatus(msg,err=false){const x=$('factPenStatus');x.textContent=msg;x.classList.toggle('is-error',err);}
function penIsCurrent(){return penLoaded?.period===selectedPeriod()&&Cloud.admin()&&!penError;}
function renderPenaltyPanel(){if(!$('factPenBody'))return;const current=penIsCurrent()?penLoaded:null,links=current?.links,freeze=!!links?.cerrado_en;
 const pick=$('factPenPeriod'),prev=pick.value;pick.replaceChildren(new Option('Selecciona periodo',''),...(current?.available||[]).filter(p=>!links.periodos.includes(p)).map(p=>{const o=new Option(p+(links.ocupados?.[p]?' · vinculado a '+links.ocupados[p]:''),p);o.disabled=!!links.ocupados?.[p];return o;}));if([...pick.options].some(o=>o.value===prev&&!o.disabled))pick.value=prev;
 pick.disabled=penBusy||freeze||!links?.autorizado;$('factPenLink').disabled=pick.disabled||!pick.value;$('factPenRefresh').disabled=penBusy||!Cloud.admin();$('factPenFreeze').disabled=penBusy||freeze||!links?.periodos.length||!links?.autorizado;$('factPenFullExport').disabled=penBusy||!current||!links?.periodos.length||!incidenciasReady||!result;
 $('factPenLinks').innerHTML=(links?.periodos||[]).map(p=>`<span><b>${safe(p)}</b> ${freeze?'· congelado':`<button type="button" class="btn-mini" data-pen-unlink="${safe(p)}" ${penBusy?'disabled':''}>Desvincular</button>`}</span>`).join('');
 const group=$('factPenGroup'),old=group.value;group.replaceChildren(new Option('Todas',''),...pdvGroups.map(g=>new Option(g.nombre,g.id)),new Option('Sin agrupación','__SIN_GRUPO__'));if([...group.options].some(o=>o.value===old))group.value=old;
 if(!current){$('factPenBody').innerHTML='<tr><td colspan="10">'+safe(penError||'Consultando vínculos…')+'</td></tr>';$('factPenFoot').innerHTML='';return;}
 if(!links.periodos.length){$('factPenBody').innerHTML='<tr><td colspan="10">Sin penalidades vinculadas. No hay descuento adicional por penalidades.</td></tr>';$('factPenFoot').innerHTML='';return;}
 const search=M.normalizePDV($('factPenSearch').value),sel=group.value;
 const list=FP.financialRows(result?.details||[],current.records,null,groupNameForPDV,true).filter(r=>(!search||r.pdv.includes(search))&&(!sel||(pdvGroupMembership.get(r.pdv)||'__SIN_GRUPO__')===sel));
 const fmt=n=>money(n/100),txt=r=>!result?'Sin facturación cargada':!incidenciasReady?'Provisional':r.netFinal==null?'Sin cálculo':fmt(r.netFinal);
 $('factPenBody').innerHTML=list.length?list.map(r=>`<tr><td><b>${safe(r.pdv)}</b><small class="pdv-group-caption">${safe(r.group)}${r.penaltyOnly?' · Solo penalidades':''}</small></td><td>${fnum(r.billingCount,0)}</td><td>${fmt(r.net)}</td><td>${fnum(r.penaltyCount,0)}</td><td>${fmt(r.original)}</td><td>${fmt(r.base)}</td><td>${fmt(r.exempt)}</td><td>${fmt(r.final)}</td><td class="amount">${txt(r)}</td><td>${r.penaltyCount||r.periods?`<button type="button" class="btn-mini" data-pen-detail="${safe(r.pdv)}">Ver detalle</button>`:''}</td></tr>`).join(''):'<tr><td colspan="10">Sin resultados.</td></tr>';
 const sum=k=>list.reduce((n,r)=>n+(r[k]||0),0);$('factPenFoot').innerHTML=list.length?`<tr><td>TOTAL</td><td>${fnum(sum('billingCount'),0)}</td><td>${fmt(sum('net'))}</td><td>${fnum(sum('penaltyCount'),0)}</td><td>${fmt(sum('original'))}</td><td>${fmt(sum('base'))}</td><td>${fmt(sum('exempt'))}</td><td>${fmt(sum('final'))}</td><td>${!result?'Sin facturación cargada':!incidenciasReady?'Provisional':list.some(r=>r.netFinal==null)?'Sin cálculo':fmt(sum('netFinal'))}</td><td></td></tr>`:'';
}
async function loadPenaltyPanel(){if(!Cloud.admin())return;const period=selectedPeriod(),gen=++penGeneration;penBusy=true;penError='';penLoaded=null;penStatus('Consultando vínculos de '+period+'…');renderPenaltyPanel();try{const loaded=await FP.load(Cloud.create(),period);if(gen!==penGeneration||period!==selectedPeriod()||!Cloud.admin())return;penLoaded=loaded;penStatus(!loaded.links.autorizado?'Sin permiso de Penalidades.':loaded.links.cerrado_en?'Congelado: '+new Date(loaded.links.cerrado_en).toLocaleString('es-PE'):loaded.links.periodos.length?'Consulta dinámica · '+loaded.records.length+' liquidaciones reales':'Sin periodos vinculados.');}catch(e){if(gen===penGeneration){penError=e.message;penStatus('Penalidades: '+e.message,true);}}finally{if(gen===penGeneration){penBusy=false;renderPenaltyPanel();renderCloseStatus();}}}
async function penChange(action,p){if(penBusy||!penIsCurrent()||!Cloud.admin())return;const period=selectedPeriod();if(action==='desvincular'&&!confirm('¿Desvincular '+p+'? No se eliminan penalidades.'))return;penBusy=true;renderPenaltyPanel();try{await FP.control(Cloud.create(),period,action,{p_penalidad:p});}catch(e){notify(e.message,true);}finally{if(period===selectedPeriod()&&Cloud.admin())await loadPenaltyPanel();}}
async function penFreeze(){if(penBusy||!penIsCurrent()||!Cloud.admin())return;const period=selectedPeriod();if(!confirm('¿Congelar TODOS los periodos vinculados a '+period+'? Se conservarán los importes y las guías de penalidad. No se podrán editar los vínculos ni volver a congelar este periodo. Revisa antes los casos pendientes.'))return;
 penBusy=true;renderPenaltyPanel();try{const loaded=await FP.load(Cloud.create(),period);if(!loaded.links.periodos.length||loaded.links.cerrado_en)throw Error('No hay vínculos dinámicos para congelar.');const snap=await FP.materialize(Cloud.create(),loaded,null,t=>penStatus('Congelando: '+t));if(period!==selectedPeriod()||!Cloud.admin())throw Error('Cambió el periodo o la sesión.');await FP.control(Cloud.create(),period,'congelar',{p_datos:snap});notify('Penalidades congeladas para '+period);}catch(e){notify('No se congeló: '+e.message,true);}finally{if(period===selectedPeriod()&&Cloud.admin())await loadPenaltyPanel();}}
async function penShowDetail(pdv){if(!penIsCurrent()||!Cloud.admin())return;const period=selectedPeriod(),gen=++penDetailGeneration;$('factPenTitle').textContent='Penalidades · '+pdv;$('factPenDetailBody').innerHTML='';$('factPenDetailStatus').textContent='Leyendo detalle confirmado…';$('factPenDialog').showModal();try{const loaded=await FP.load(Cloud.create(),period),snap=await FP.materialize(Cloud.create(),loaded,new Set([pdv]),t=>{if(gen===penDetailGeneration)$('factPenDetailStatus').textContent=t;});if(gen!==penDetailGeneration||period!==selectedPeriod()||!Cloud.admin())return;const fmt=n=>money(n/100);$('factPenDetailBody').innerHTML=snap.registros.flatMap(r=>r.groups.map(g=>`<tr><td>${safe(r.period)}</td><td>${safe(g.type)}</td><td>${safe(g.reason)}</td><td>${g.guides}</td><td>${g.count}</td><td>${fmt(g.original)}</td><td>${fmt(g.base)}</td><td>${fmt(g.exempt)}</td><td>${fmt(g.final)}</td></tr>`)).join('')||'<tr><td colspan="9">Sin penalidades.</td></tr>';$('factPenDetailStatus').textContent='Penalidad final: '+fmt(FP.aggregate(snap.registros).final)+' · '+(snap.cerrado_en?'Congelado':'Consulta dinámica');}catch(e){if(gen===penDetailGeneration)$('factPenDetailStatus').textContent=e.message;}}
async function penExportSnapshot(period,pdvs=null){const links=await FP.control(Cloud.create(),period);if(!links.periodos.length)return null;const loaded=await FP.load(Cloud.create(),period,links);return FP.materialize(Cloud.create(),loaded,pdvs,t=>setStatus('Penalidades: '+t));}
function penScope(details,all=false){return all?null:new Set(details.map(r=>M.normalizePDV(r.pdv)));}
function penAddSheets(book,snap,details,fullCounts,groupFor=groupNameForPDV,penOnly=false){if(snap?.periodos?.length)FP.sheets(book,snap,details,fullCounts,groupFor,addStyledSheet,{penOnly});return book;}
async function penFullExport(){if(!Cloud.admin()||!incidenciasReady||periodLoading||batchExportBusy||!result)return;const period=selectedPeriod();batchExportBusy=true;$('factPenFullExport').disabled=true;try{const details=result?.details||[],summary=result?.summary||[],settings=structuredClone({...config,period,refPeriod:$('refPeriod').value}),stats=structuredClone(sourceStats||{}),snap=await penExportSnapshot(period);if(!snap)throw Error('No hay penalidades vinculadas.');if(period!==selectedPeriod()||!Cloud.admin())throw Error('Cambió el periodo o sesión.');const book=buildExportWorkbook(summary,details,settings,stats);penAddSheets(book,snap,details,FP.counts(details));if(period!==selectedPeriod()||!Cloud.admin())throw Error('Cambió el periodo o sesión.');await downloadStyledWorkbook(book,'LIQUIDACION_COMPLETA_'+period);}catch(e){notify(e.message,true);}finally{batchExportBusy=false;renderPenaltyPanel();}}
function bindPenaltyEvents(){ $('factPenPeriod').addEventListener('change',()=>{$('factPenLink').disabled=penBusy||!$('factPenPeriod').value;});$('factPenLink').addEventListener('click',()=>penChange('vincular',$('factPenPeriod').value));$('factPenRefresh').addEventListener('click',loadPenaltyPanel);$('factPenFreeze').addEventListener('click',penFreeze);$('factPenLinks').addEventListener('click',e=>{const b=e.target.closest('[data-pen-unlink]');if(b)penChange('desvincular',b.dataset.penUnlink);});$('factPenBody').addEventListener('click',e=>{const b=e.target.closest('[data-pen-detail]');if(b)penShowDetail(b.dataset.penDetail);});$('factPenDialogClose').addEventListener('click',()=>{++penDetailGeneration;$('factPenDialog').close();});$('factPenSearch').addEventListener('input',renderPenaltyPanel);$('factPenGroup').addEventListener('change',renderPenaltyPanel);$('factPenFullExport').addEventListener('click',penFullExport);}

let rpGeneration=0,rpImageGeneration=0,rpModel=null,rpView=null,rpBlob=null,rpPeriod='',rpSession='',rpSource=null,rpIncReady=false;
function resetResumenPDV(){++rpGeneration;rpModel=null;rpView=null;rpBlob=null;if($('rpDialog')?.open)$('rpDialog').close();}
function rpButtons(enabled){$('rpDownload').disabled=!enabled;$('rpCopy').disabled=!enabled;}
async function openResumenPDV(pdv,groupId){
 if(!Cloud.admin()||!result||periodLoading||!config)return notify('Carga y calcula el periodo antes de consultar el resumen.',true);
 const period=selectedPeriod(),session=Cloud.user()?.id,source=result,rule=structuredClone(config.rule),incReady=incidenciasReady,group=!!groupId;
 const title=group?pdvGroups.find(g=>g.id===groupId)?.nombre:pdv;if(!title)return;
 const members=new Set(group?[...pdvGroupMembership].filter(([,id])=>id===groupId).map(([p])=>M.normalizePDV(p)):[M.normalizePDV(pdv)]);
 const details=source.details.filter(r=>members.has(M.normalizePDV(r.pdv)));
 const gen=++rpGeneration;rpModel=null;rpView=null;rpBlob=null;rpPeriod=period;rpSession=session;rpSource=source;rpIncReady=incReady;$('rpReport').innerHTML='';rpButtons(false);$('rpStatus').textContent='Consultando penalidades vinculadas…';if(!$('rpDialog').open)$('rpDialog').showModal();
 const valid=()=>gen===rpGeneration&&$('rpDialog').open&&period===selectedPeriod()&&session===Cloud.user()?.id&&Cloud.admin()&&source===result&&incReady===incidenciasReady;
 try{const loaded=await FP.load(Cloud.create(),period);if(!valid())throw Error('Cambió el periodo o cálculo. Vuelve a abrir el resumen.');
 const snap=loaded.links.periodos.length?await FP.materialize(Cloud.create(),loaded,members,t=>{if(valid())$('rpStatus').textContent=t;}):{periodo:period,periodos:[],registros:[]};
 if(!valid())throw Error('Cambió el periodo o cálculo. Vuelve a abrir el resumen.');
 rpModel=window.FacturacionResumenPDV.build({title,period,details,snapshot:snap,rule,group,area:group?'':groupNameForPDV(pdv)==='SIN GRUPO'?'':groupNameForPDV(pdv),members:[...members],incidenciasReady:incReady});await rpRenderLanguage();
 }catch(e){if(gen===rpGeneration){rpButtons(false);$('rpStatus').textContent=e.message;}}
}
function rpValid(){return $('rpDialog').open&&Cloud.admin()&&rpPeriod===selectedPeriod()&&rpSession===Cloud.user()?.id&&rpSource===result&&rpIncReady===incidenciasReady;}
function rpStatus(text){$('rpStatus').textContent=text;window.FacturacionI18n?.translateUi($('rpStatus'));}
async function rpRenderLanguage(){
 if(!rpModel||!rpValid())return;const gen=rpGeneration,img=++rpImageGeneration,lang=window.FacturacionI18n?.getLanguage()||'es',R=window.FacturacionResumenPDV;
 rpBlob=null;rpButtons(false);rpView=R.localize(rpModel,lang);const view=rpView;$('rpReport').innerHTML=R.html(view);rpStatus('Preparando imagen…');
 const valid=()=>gen===rpGeneration&&img===rpImageGeneration&&rpValid()&&rpView===view;
 try{if(document.fonts?.ready)await document.fonts.ready;if(!valid())return;const blob=await R.png(view);if(!valid())return;rpBlob=blob;rpStatus('');rpButtons(true);}catch(e){if(valid()){rpButtons(false);rpStatus(e.message);}}
}
function bindResumenPDV(){const d=$('rpDialog');window.addEventListener('facturacion-languagechange',()=>{if(d.open&&rpModel)void rpRenderLanguage();});$('rpClose').addEventListener('click',resetResumenPDV);d.addEventListener('close',()=>{++rpGeneration;rpModel=null;rpView=null;rpBlob=null;rpButtons(false);});
 const ready=()=>rpBlob&&rpModel&&rpView&&rpView.lang===(window.FacturacionI18n?.getLanguage()||'es')&&Cloud.admin()&&rpPeriod===selectedPeriod()&&rpSession===Cloud.user()?.id&&rpSource===result&&rpIncReady===incidenciasReady;
 $('rpDownload').addEventListener('click',()=>{if(!ready())return;const u=URL.createObjectURL(rpBlob),a=document.createElement('a');a.href=u;a.download=rpView.filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);rpStatus('Imagen PNG generada.');});
 $('rpCopy').addEventListener('click',async()=>{if(!ready())return;try{if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')throw Error('Portapapeles no disponible.');await navigator.clipboard.write([new ClipboardItem({'image/png':rpBlob})]);rpStatus('Imagen copiada.');}catch(e){rpStatus('No se pudo copiar. Usa Generar imagen para descargar el PNG.');}});
}
window.addEventListener('DOMContentLoaded',initialize);
})();
