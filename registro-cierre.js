(()=>{
'use strict';
const $=id=>document.getElementById(id),cfg=window.V16_CONFIG;
const token=new URLSearchParams(location.hash.slice(1)).get('token')||'';
let identity='',busy=false,locked=false,completed=false,verified=false,stream=null,slot=0,requestId=0,ready=false,preparation=null,sendPhotos=null,sendNote='';
const photos=new Map(),video=$('cameraVideo');
const msg=(s,e=false)=>{$('submitStatus').textContent=s;$('submitStatus').classList.toggle('error',e);};
async function api(action,data){
 if(!cfg?.url||!cfg?.key)throw Error('Configuración no disponible');
 const res=await fetch(cfg.url+'/functions/v1/cierre-evidencias',{method:'POST',headers:{'Content-Type':'application/json',apikey:cfg.key},body:JSON.stringify({action,token,data:{...data,identifier:identity}}),cache:'no-store',referrerPolicy:'no-referrer'});
 const out=await res.json();if(!res.ok||out.error)throw Error(out.error||'No se pudo completar el envío');return out;
}
if(!/^[a-f0-9]{64}$/.test(token)){$('identifyForm').hidden=true;msg('Enlace individual inválido. Solicita un enlace vigente a tu encargado.',true);return;}
function render(){
 for(let i=1;i<=3;i++){
  const im=$('preview'+i),p=photos.get(i);im.hidden=!p;if(p)im.src='data:image/jpeg;base64,'+p;else im.removeAttribute('src');
  $('take'+i).textContent=p?'Volver a tomar':'Tomar foto '+i;
  $('take'+i).disabled=busy||locked||!!slot;
  $('remove'+i).hidden=!p;$('remove'+i).disabled=busy||locked||!!slot;
 }
 $('note').disabled=locked||busy;
 $('send').disabled=completed||busy||!!slot||!photos.has(1);
 $('send').textContent=locked?'Reintentar envío':'Registrar cierre';
 $('retryHint').hidden=!locked||completed;
}
for(let i=1;i<=3;i++){
 const box=document.createElement('div');box.className='camera-slot';
 box.innerHTML=`<strong>Foto ${i} · ${i===1?'Obligatoria':'Opcional'}</strong><img id="preview${i}" hidden alt="Vista previa foto ${i}"><button class="camera-take" type="button" id="take${i}">Tomar foto ${i}</button><button class="camera-remove" type="button" id="remove${i}" hidden>Quitar foto</button>`;
 $('fileGrid').append(box);$('take'+i).addEventListener('click',()=>openCamera(i));$('remove'+i).addEventListener('click',()=>{if(!busy&&!locked&&!slot){photos.delete(i);render();}});
}
function stopTracks(s){if(s)for(const t of s.getTracks())t.stop();}
function closeCamera(){
 requestId++;const old=stream;stream=null;slot=0;ready=false;stopTracks(old);video.pause();video.srcObject=null;$('cameraPanel').hidden=true;$('cameraCapture').disabled=true;$('cameraStatus').textContent='';render();
}
function cameraError(e){
 if(e.name==='NotAllowedError'||e.name==='SecurityError')return 'No se pudo acceder a la cámara. Autoriza el permiso en el navegador y vuelve a intentarlo. Si estás en WhatsApp, abre el enlace en Chrome o Safari.';
 if(e.name==='NotFoundError'||e.name==='OverconstrainedError')return 'No se encontró una cámara disponible en este dispositivo.';
 if(e.name==='NotReadableError'||e.name==='AbortError')return 'La cámara está ocupada o no disponible. Cierra otras aplicaciones que la estén utilizando e inténtalo de nuevo.';
 return e.message||'No se pudo abrir la cámara.';
}
async function openCamera(i){
 if(!verified||busy||locked||slot||completed)return;
 if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){msg('La cámara en vivo no está disponible. Abre el enlace HTTPS en Chrome o Safari actualizado. No se permite utilizar la galería.',true);return;}
 slot=i;ready=false;const current=++requestId;$('cameraPanel').hidden=false;$('cameraTitle').textContent='Tomar foto '+i;$('cameraStatus').textContent='Solicitando acceso a la cámara…';$('cameraCapture').disabled=true;render();
 try{
  const s=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1600},height:{ideal:1200}}});
  if(current!==requestId){stopTracks(s);return;}
  stream=s;for(const t of s.getVideoTracks())t.addEventListener('ended',()=>{if(stream===s){closeCamera();msg('La cámara se desconectó. Vuelve a tomar la fotografía.',true);}});
  video.srcObject=s;video.muted=true;await video.play();
  if(current!==requestId)return;
  ready=true;$('cameraStatus').textContent='Encuadra el almacén y pulsa Capturar fotografía.';$('cameraCapture').disabled=false;$('cameraPanel').scrollIntoView({block:'nearest'});
 }catch(e){if(current!==requestId)return;closeCamera();msg(cameraError(e),true);}
}
// El único origen de fotos es un fotograma del vídeo activo; no hay selector de archivos.
function captureJpeg(){
 const w=video.videoWidth,h=video.videoHeight;if(!ready||!stream||!stream.getVideoTracks().some(t=>t.readyState==='live')||video.readyState<2||!w||!h)throw Error('La cámara aún no está lista. Inténtalo nuevamente.');
 let ratio=Math.min(1,1280/Math.max(w,h));const c=document.createElement('canvas');
 for(let i=0;i<6;i++){
  c.width=Math.round(w*ratio);c.height=Math.round(h*ratio);if(c.width<320||c.height<200)throw Error('La resolución de la cámara es insuficiente. Prueba girar el celular o usa otra cámara.');
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(video,0,0,c.width,c.height);
  const b=c.toDataURL('image/jpeg',Math.max(.55,.82-i*.05)).split(',')[1];if(b&&b.length<=800000)return b;ratio*=.86;
 }
 throw Error('No se pudo comprimir la fotografía. Vuelve a tomarla.');
}
$('cameraCancel').addEventListener('click',closeCamera);
$('cameraCapture').addEventListener('click',()=>{if(!slot||busy||locked)return;try{const i=slot;photos.set(i,captureJpeg());closeCamera();msg('Foto '+i+' capturada. Puedes revisarla antes de enviar.');}catch(e){$('cameraStatus').textContent=e.message;}});
// Liberar la cámara al salir del formulario, incluso si el permiso sigue pendiente.
window.addEventListener('pagehide',closeCamera);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&slot)closeCamera();});
$('identifyForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;if(b.disabled||verified)return;b.disabled=true;identity=$('identifier').value.trim();try{const model=await api('identify',{});$('identified').textContent=model.pdv+' · '+model.area+' · '+model.today;verified=true;if(model.status==='EXCLUDED'){msg('El cierre de hoy está justificado como excluido. No necesitas enviar fotografías.');$('uploadForm').hidden=true;}else if(['REVIEW','COMPLETE'].includes(model.status)){msg('Ya registraste tu cierre de hoy. No necesitas volver a enviarlo.');$('uploadForm').hidden=true;}else{$('uploadForm').hidden=false;msg(model.status==='INVALID'?'Tu cierre anterior fue invalidado. Puedes registrar una corrección.':'Identificador validado. Toma las fotografías desde la cámara.');}$('identifier').readOnly=true;b.hidden=true;render();window.iniciarBandeja43?.({token,identifier:identity,pdv:model.pdv,antesDeSalir:()=>{if(busy||locked)return false;if(slot)closeCamera();return true}});}catch(e){msg(e.message,true);}finally{b.disabled=false;}};
$('uploadForm').onsubmit=async e=>{
 e.preventDefault();if(busy||completed||!verified||slot)return;if(!photos.has(1))return msg('Toma la foto 1 obligatoria antes de enviar.',true);
 busy=true;
 if(!locked){sendPhotos=[1,2,3].map(i=>photos.get(i)).filter(Boolean);sendNote=$('note').value;locked=true;}
 render();
 try{
  msg('Preparando registro…');
  // Conservar la reserva si el envío se interrumpe. El servidor fija la hora y estampa las fotos.
  if(!preparation)preparation=await api('begin',{count:sendPhotos.length,note:sendNote});
  const prep=preparation,done=new Set(prep.done||[]);
  for(let i=0;i<sendPhotos.length;i++){if(done.has(i+1))continue;msg(`Guardando fotografía ${i+1} de ${sendPhotos.length}…`);await api('upload',{job:prep.id,idx:i+1,photo:sendPhotos[i]});done.add(i+1);prep.done=[...done];}
  const out=await api('finish',{job:prep.id});completed=true;closeCamera();$('uploadForm').hidden=true;$('identifyForm').hidden=true;$('receipt').hidden=false;$('receipt').textContent='Cierre registrado correctamente · '+prep.pdv+' · '+prep.stamp+' (Perú). Código: '+out.id.slice(0,12)+'. Pendiente de validación.';msg('');photos.clear();sendPhotos=null;
 }catch(e){msg(e.message+'\nReintenta con las mismas fotos y observación sin recargar. Si el envío venció, contacta al encargado antes de iniciar otro.',true);}finally{busy=false;render();}
};
render();
})();
