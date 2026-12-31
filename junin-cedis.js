// Ajuste explícito de PDV LISTA. La publicación normal aplica los permisos del servidor.
(function(root){
 'use strict';
 const id='JUNIN.CEDIS';
 const clean=v=>String(v??'').trim();
 const norm=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ');
 const key=v=>norm(clean(v).split('|')[0]).replace(/\.PDV$/,'').replace(/\s/g,'');
 const cedis=v=>/^JUNIN[.-]?CEDIS$/.test(key(v));
 const junin=v=>norm(clean(v).split('/')[0])==='JUNIN';
 function columns(rows){
   if(!Array.isArray(rows)||!Array.isArray(rows[0])||rows.length<2)throw Error('Falta la fuente PDV LISTA. Carga el catálogo vigente y revisa el área de Junín.');
   const head=rows[0].map(norm);
   function index(name,optional=false){
     const n=head.indexOf(name);
     if((n<0&&!optional)||n!==head.lastIndexOf(name))throw Error('Revisa la columna '+name+' de PDV LISTA. Debe aparecer una sola vez.');
     return n;
   }
   return {main:index('NOMBRE SIMPLE'),alt:index('NOMBRE.SIMPLE2'),area:index('AREA 区域1'),region:index('REGION'),manager:index('ENCARGADO'),full:index('NAME 名称',true)};
 }
 function inspect(rows,prior=null){
   const h=columns(rows),places=new Map(),found=[];
   for(let i=1;i<rows.length;i++){
     const row=rows[i];
     if(!Array.isArray(row))throw Error('PDV LISTA contiene una fila inválida.');
     const point=key(row[h.main]);
     if(cedis(point)||cedis(row[h.alt])||cedis(row[h.full])){
       if(point!==id)throw Error('La fila '+(i+1)+' usa otro nombre o alias para JUNIN.CEDIS. Revisa NOMBRE SIMPLE antes de vincular el centro.');
       found.push(i);
     }
     if(!/^JUN-\d+[A-Z]?$/.test(point)||!junin(row[h.area]))continue;
     const area=clean(row[h.area]),region=clean(row[h.region]);
     if(!region)throw Error('Falta la región de '+point+'. Revisa PDV LISTA.');
     const k=JSON.stringify([area,region]);
     if(!places.has(k))places.set(k,{area,region,points:new Set()});
     places.get(k).points.add(point);
   }
   if(found.length>1)throw Error('Hay varias filas de JUNIN.CEDIS. Deja una sola ficha en PDV LISTA.');
   if(places.size!==1)throw Error(places.size?'Los PDV de Junín tienen distintas áreas o regiones. Revisa las filas JUN-xx antes de vincular.':'No se encontró el área Junín en los PDV JUN-xx de PDV LISTA.');
   const {area,region,points}=places.values().next().value;
   const idx=found[0],src=idx?rows[idx]:null;
   if(src&&clean(src[h.area])&&!junin(src[h.area])&&!['JUNIN · CEDIS','PDV SIN COINCIDENCIA','ZONA NO ASIGNADA'].includes(norm(src[h.area])))
     throw Error('JUNIN.CEDIS ya tiene otra área en PDV LISTA. Verifica su asignación antes de cambiarla.');
   if(src&&clean(src[h.region])&&norm(src[h.region])!==norm(region)&&!['CENTROS DE DISTRIBUCION','SIN REGION'].includes(norm(src[h.region])))
     throw Error('La región actual de JUNIN.CEDIS difiere de la de Junín. Revisa el catálogo antes de cambiarla.');
   if(prior&&(!junin(prior.area)||norm(prior.region)!==norm(region)))
     throw Error('El catálogo anterior y el Excel nuevo tienen regiones o áreas incompatibles para JUNIN.CEDIS.');
   const row=src?src.slice():Array(rows[0].length).fill('');
   if(!src){
     row[h.main]=id;row[h.alt]='JUNINCEDIS';
     if(h.full>=0)row[h.full]='JUNIN.Cedis';
     if(prior){
       row[h.manager]=prior.encargado||'';
       if(prior.alterno!==undefined)row[h.alt]=prior.alterno;
     }
   }
   row[h.area]=area;row[h.region]=region;
   const changed=!src||clean(src[h.area])!==area||clean(src[h.region])!==region;
   const next=rows.slice();if(changed)next[idx??rows.length]=row;
   return {rows:next,area,region,encargado:clean(row[h.manager]),alterno:clean(row[h.alt]),samples:points.size,changed,created:!src};
 }
 function prepare(rows,pc){
   const p=inspect(rows);
   if(!p.changed)return {message:'JUNIN.CEDIS ya figura en '+p.area+' · '+p.region+'. En Usuarios comprueba el área exacta o asigna el PDV directamente. En el resumen pulsa Limpiar.'};
   const text=(p.created?'Agregar':'Vincular')+' JUNIN.CEDIS en PDV LISTA\n\nÁrea · '+p.area+'\nRegión · '+p.region+'\nCoincide con '+p.samples+' PDV de Junín.\n\nLas cuentas autorizadas para esta área, esta región o el propio centro podrán ver sus guías. Se conservan los demás PDV y los perfiles de usuario.\n\n'+(pc?'¿Preparar el cambio en esta PC? Puedes revisarlo antes de publicar.':'¿Recalcular las guías y publicar el catálogo actualizado en Supabase?');
   if(!root.confirm(text))return {message:'Operación cancelada. Se conserva el catálogo vigente.'};
   return {rows:p.rows,message:'JUNIN.CEDIS · '+p.area+' · '+p.region};
 }
 // Solo cuando se sustituye la lista completa y se perdería una ficha ya vinculada.
 function preserve(rows,previous){
   if(!previous?.length)return rows;
   const old=columns(previous);
   const matches=previous.slice(1).filter(r=>key(r[old.main])===id);
   if(matches.length!==1||!junin(matches[0][old.area]))return rows;
   const h=columns(rows);
   const present=rows.slice(1).filter(r=>key(r[h.main])===id);
   if(present.length>1)throw Error('Hay varias fichas de JUNIN.CEDIS en el Excel nuevo. Revisa PDV LISTA.');
   if(present.length===1){
     if(!junin(present[0][h.area])||norm(present[0][h.region])!==norm(matches[0][old.region])){
       if(!root.confirm('La ficha de JUNIN.CEDIS del Excel cambia su área o región. Esto puede quitar el acceso a los encargados de Junín. ¿Usar la nueva asignación?'))
         throw Error('Se canceló la sustitución de PDV LISTA. Revisa el área y la región de JUNIN.CEDIS.');
     }
     return rows;
   }
   const prior=matches[0];
   const p=inspect(rows,{area:prior[old.area],region:prior[old.region],encargado:prior[old.manager],alterno:prior[old.alt]});
   const alias=key(prior[old.alt]);
   if(alias&&rows.slice(1).some(r=>key(r[h.main])===alias||key(r[h.alt])===alias))
     throw Error('Otro PDV usa el alias anterior de JUNIN.CEDIS. Revisa NOMBRE.SIMPLE2.');
   // Si cambió el orden del Excel, conservar los demás campos por encabezado.
   const oldHead=previous[0].map(norm),newHead=rows[0].map(norm),added=p.rows.at(-1);
   newHead.forEach((name,j)=>{
     if(!name||[h.main,h.alt,h.area,h.region,h.manager].includes(j))return;
     const col=oldHead.indexOf(name);
     if(col>=0&&col===oldHead.lastIndexOf(name)&&newHead.indexOf(name)===newHead.lastIndexOf(name)&&prior[col]!=null)added[j]=prior[col];
   });
   if(!root.confirm('El Excel nuevo omite JUNIN.CEDIS. ¿Conservar su ficha en '+p.area+' · '+p.region+'? Si cancelas, se detendrá la preparación de PDV LISTA.'))
     throw Error('Se canceló la sustitución de PDV LISTA. Revisa la ficha de JUNIN.CEDIS.');
   return p.rows;
 }
 root.CedisJunin46={inspect,prepare,preserve};
})(globalThis);
