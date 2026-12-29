(()=>{
'use strict';
const $=id=>document.getElementById(id);
function drawGuideQR(canvas){
 try{
  const qr=new window.PdvQR(-1,0);qr.addData(canvas.dataset.guia);qr.make();
  const n=qr.getModuleCount(),scale=6;
  canvas.width=canvas.height=(n+8)*scale;
  const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='black';
  for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))ctx.fillRect((c+4)*scale,(r+4)*scale,scale,scale);
 }catch{canvas.replaceWith(el('small','No se pudo generar el QR. Usa Copiar.'))}
}
const qrObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
 for(const e of entries)if(e.isIntersecting){qrObserver.unobserve(e.target);drawGuideQR(e.target)}
},{rootMargin:'450px 0px'}):null;
function el(tag,text,cls){
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 if(cls)node.className=cls;
 return node;
}
function button(text,action,cls){
 const b=el('button',text,cls);b.type='button';b.onclick=action;return b;
}
const stamp=v=>new Date(v).toLocaleString('es-PE',{timeZone:'America/Lima',dateStyle:'short',timeStyle:'short'});
const driver=x=>String(x.tarjeta.repartidor||'').trim();
const groupKey=x=>driver(x).toUpperCase();
function group(rows){
 const map=new Map();
 for(const x of rows){const k=groupKey(x);if(!map.has(k))map.set(k,[]);map.get(k).push(x)}
 return [...map.values()].sort((a,b)=>Number(!driver(a[0]))-Number(!driver(b[0]))||driver(a[0]).localeCompare(driver(b[0]),'es'));
}
const hours=ms=>ms>0?Math.max(0,(Date.now()-ms)/3600000):null;
function critical(x,key){return hours(x.tarjeta[key+'Ms'])>=(key==='brecha'?120:600)}
window.iniciarBandeja43=({token,identifier,pdv,antesDeSalir})=>{
 let view='cierre',generation=0,chosen=[],posting=false;
 const dialog=$('pdvDialog'),rows=$('pdvRows'),info=$('pdvInfo');
 $('pdvNav').hidden=false;
 document.querySelector('.public-shell h1').textContent='Portal · '+pdv;
 async function request(action,data={}){
  const config=window.V16_CONFIG;
  const res=await fetch(config.url+'/functions/v1/pdv-atenciones',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.key},body:JSON.stringify({token,identifier,action,data}),cache:'no-store',referrerPolicy:'no-referrer'});
  const result=await res.json();
  if(!res.ok||result.error)throw Error(result.error||'No se pudo abrir la bandeja.');
  return result;
 }
 function attend(list){
  if(!list.length||posting)return;
  chosen=list;
  const need=list.some(x=>x.tarjeta.cola);
  $('pdvDialogTitle').textContent=list.length===1?'Atender '+list[0].guia:'Atender '+list.length+' guías';
  $('pdvPrompt').textContent=(driver(list[0])||'Sin repartidor asignado')+' · '+(list.length>1?'El comentario se aplicará a toda la selección. ':'')+'La atención se registra en el historial y retira cada guía de ambos grupos.';
  $('pdvLabel').textContent=need?'Comentario obligatorio por cola larga':'Comentario opcional';
  $('pdvNota').required=need;$('pdvNota').value='';$('pdvError').textContent='';
  dialog.showModal();
 }
 dialog.oncancel=e=>{if(posting)e.preventDefault()};
 $('pdvCancel').onclick=()=>dialog.close();
 $('pdvSend').onclick=async()=>{
  if(posting||!chosen.length)return;
  const nota=$('pdvNota').value.trim();
  if(!nota&&chosen.some(x=>x.tarjeta.cola)){$('pdvError').textContent='Escribe el comentario de cola larga.';$('pdvNota').focus();return}
  posting=true;$('pdvSend').disabled=$('pdvCancel').disabled=true;
  try{
   const result=await request('atender',{items:chosen.map(({id,version})=>({id,version})),nota});
   dialog.close();chosen=[];await load('pendientes',result.cantidad+' atendida(s). ');
  }catch(e){$('pdvError').textContent=e.message}
  finally{posting=false;$('pdvSend').disabled=$('pdvCancel').disabled=false}
 };
 function card(x,check){
  const t=x.tarjeta,box=el('article',null,'pdvCard'),head=el('div',null,'pdvTop'),label=el('label');
  if(check)label.append(check);
  label.append(el('strong',x.guia));head.append(label,el('small',x.estado==='PENDIENTE'?stamp(x.fecha):x.estado+' · '+stamp(x.resuelta)));box.append(head);
  if(!check)box.append(el('p',driver(x)||'Sin repartidor asignado'));
  const details=[];
  for(const key of ['brecha','cola'])if(t[key]){
   const h=hours(t[key+'Ms']);
   details.push((key==='cola'?'Cola larga':'Brecha')+(check&&h!==null?' · '+Math.floor(h)+' h':''));
  }
  box.append(el('small',details.join('  /  '),check&&(critical(x,'brecha')||critical(x,'cola'))?'urgent':''));
  box.append(el('p',[t.distrito,t.escaneo,t.fechaEscaneo].filter(Boolean).join(' · ')));
  if(t.comentario)box.append(el('p',t.comentario,'pdvText'));
  if(x.respuesta)box.append(el('p','Respuesta del PDV · '+x.respuesta,'pdvReply'));
  const actions=el('div',null,'pdvActions'),canvas=el('canvas');canvas.dataset.guia=x.guia;canvas.setAttribute('aria-label','QR de la guía '+x.guia);canvas.setAttribute('role','img');
  actions.append(button('Copiar',async e=>{const b=e.currentTarget;try{await navigator.clipboard.writeText(x.guia);b.textContent='Copiada'}catch{info.textContent='Mantén presionado el número para copiarlo.'}}));
  if(check)actions.append(button('Atender',()=>attend([x]),'primary'));
  box.append(canvas,actions);
  if(qrObserver)qrObserver.observe(canvas);else drawGuideQR(canvas);
  return box;
 }
 function section(data,key,title){
  const list=data.filter(x=>x.tarjeta[key]);
  rows.append(el('h3',title+' · '+list.length,'category'+(key==='cola'?' queue':'')));
  for(const members of group(list)){
   members.sort((a,b)=>Number(critical(b,key))-Number(critical(a,key)));
   const fold=el('details');fold.append(el('summary',(driver(members[0])||'Sin repartidor asignado')+' · '+members.length));
   rows.append(fold);
   fold.ontoggle=()=>{
    if(!fold.open||fold.children.length>1)return;
    const controls=el('div',null,'pdvActions'),label=el('label'),all=el('input'),selected=new Set(),checks=[];
    all.type='checkbox';label.append(all,document.createTextNode('Todas'));
    const send=button('Atender (0)',()=>attend([...selected]),'primary');send.disabled=true;controls.append(label,send);fold.append(controls);
    const update=()=>{send.disabled=!selected.size||selected.size>500;send.textContent=selected.size>500?'Máximo 500':'Atender ('+selected.size+')';all.checked=members.length===selected.size;all.indeterminate=!!selected.size&&!all.checked};
    members.forEach(x=>{
     const c=el('input');c.type='checkbox';checks.push(c);
     c.onchange=()=>{c.checked?selected.add(x):selected.delete(x);update()};
     fold.append(card(x,c));
    });
    all.onchange=()=>{selected.clear();checks.forEach((c,i)=>{c.checked=all.checked;if(all.checked)selected.add(members[i])});update()};
   };
  }
 }
 async function load(next,prefix=''){
  const id=++generation;view=next;
  $('pdvDaily').hidden=view!=='cierre';$('pdvInbox').hidden=view==='cierre';
  for(const b of $('pdvNav').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.view===view));
  if(view==='cierre')return;
  $('pdvTitle').textContent=next==='pendientes'?'Guías por atender':'Historial de atención';
  qrObserver?.disconnect();rows.replaceChildren();info.textContent=prefix+'Consultando…';
  try{
   const unique=new Map();
   for(let offset=0;;offset+=200){
    const page=await request(next,{offset});if(id!==generation)return;
    if(!Array.isArray(page))throw Error('Respuesta inválida.');
    for(const x of page.slice(0,200))unique.set(x.id,x);
    if(page.length<=200)break;
   }
   const data=[...unique.values()];
   if(view==='pendientes'){
    $('pdvCount').textContent=data.length;
    info.textContent=prefix+(data.length?data.length+' guías únicas. Abre un repartidor para atender. Una guía puede aparecer en ambos grupos.':'No hay guías pendientes.');
    section(data,'brecha','Brecha de trazabilidad');section(data,'cola','Cola larga');
   }else{
    info.textContent=data.length?'Atenciones del PDV y retiros automáticos por firma.':'Aún no hay atenciones.';
    let cursor=0;const more=button('Ver más',append);
    function append(){more.remove();for(const x of data.slice(cursor,cursor+30))rows.append(card(x));cursor+=30;if(cursor<data.length)rows.append(more)}
    append();
   }
  }catch(e){if(id===generation){rows.replaceChildren();info.textContent=prefix+e.message}}
 }
 $('pdvNav').onclick=e=>{const b=e.target.closest('button');if(!b||posting||b.dataset.view===view)return;if(view==='cierre'&&!antesDeSalir())return;load(b.dataset.view)};
 $('pdvReload').onclick=()=>load(view);
 request('pendientes').then(p=>{if(!generation&&Array.isArray(p))$('pdvCount').textContent=p.length>200?'200+':p.length}).catch(()=>{});
};
})();
