import {PDFDocument, StandardFonts, rgb, dibujarTexto, envolverTexto, JSZip} from './detalle-pdv-deps.js?v=1830';

const campos=['guia','encargado','empleadoEntrega','destino','tipo','actualizacion','comentario','comentarioGestion'];
const encabezados=(principal)=>['QR','GUÍA','ENCARGADO','EMPLEADO DE ENTREGA','DESTINO · Departamento / Provincia / Distrito','TIPO','ÚLTIMA ACTUALIZACIÓN Y ESCANEO MÁS RECIENTE',principal,'COMENTARIO DE GESTIÓN · ENCARGADO'];
const s=v=>String(v??'');
const xml=v=>s(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const pausa=()=>new Promise(r=>setTimeout(r,0));
function comprobar(signal){if(signal?.aborted)throw Error('Exportación cancelada.');}
const xmlDoc=body=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+body;
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const P='http://schemas.openxmlformats.org/package/2006/relationships';
const D='http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const A='http://schemas.openxmlformats.org/drawingml/2006/main';
const rels=items=>xmlDoc('<Relationships xmlns="'+P+'">'+items.map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+R+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>');
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.';
const celda=(col,fila,val,estilo)=>'<c r="'+col+fila+'" s="'+estilo+'" t="inlineStr"><is><t xml:space="preserve">'+xml(val)+'</t></is></c>';
const pngBase64=imagen=>{const m=/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(imagen||'');if(!m)throw Error('No se pudo obtener el QR en formato PNG.');return m[1];};
const widths=[15,24,18,25,28,36,35,53,49,49];
const col=i=>String.fromCharCode(65+i);
const estilo=xmlDoc('<styleSheet xmlns="'+NS+'"><fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FF153E67"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE8F5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF94A3B8"/></left><right style="thin"><color rgb="FF94A3B8"/></right><top style="thin"><color rgb="FF94A3B8"/></top><bottom style="thin"><color rgb="FF94A3B8"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
// Anclaje de dos celdas con ambos extremos dentro de la celda A de la guía.
// Equivale en Excel a "Mover y cambiar tamaño con celdas": el QR se oculta al filtrar su fila.
function anclaImagen(i,fila,alturaAcumuladaPx){
 const n=i+1,EMU=9525,margen=6*EMU,ext=92*EMU,fin=margen+ext,r=fila-1;
 const marca=(tag,offset)=>'<xdr:'+tag+'><xdr:col>0</xdr:col><xdr:colOff>'+offset+'</xdr:colOff><xdr:row>'+r+'</xdr:row><xdr:rowOff>'+offset+'</xdr:rowOff></xdr:'+tag+'>';
 return '<xdr:twoCellAnchor editAs="twoCell">'+marca('from',margen)+marca('to',fin)+'<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="'+n+'" name="QR '+n+'"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId'+n+'"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="'+margen+'" y="'+(alturaAcumuladaPx*EMU+margen)+'"/><a:ext cx="'+ext+'" cy="'+ext+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>';
}
export async function crearExcelDetalle(rows,{principal='COMENTARIO ADMINISTRADOR',signal,onProgress=()=>{}}={}){
 if(!rows.length)throw Error('No hay guías seleccionadas.');
 const zip=new JSZip(),h=encabezados(principal);h.splice(2,0,'PDV');
 zip.file('[Content_Types].xml',xmlDoc('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="'+mime+'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="'+mime+'styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+mime+'worksheet+xml"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>'));
 zip.file('_rels/.rels',rels([['rId1','officeDocument','xl/workbook.xml']]));
 zip.file('xl/workbook.xml',xmlDoc('<workbook xmlns="'+NS+'" xmlns:r="'+R+'"><sheets><sheet name="Detalle" sheetId="1" r:id="rId1"/></sheets></workbook>'));
 zip.file('xl/_rels/workbook.xml.rels',rels([['rId1','worksheet','worksheets/sheet1.xml'],['rId2','styles','styles.xml']]));
 zip.file('xl/styles.xml',estilo);
 const filas=['<row r="1" ht="34" customHeight="1">'+h.map((v,i)=>celda(col(i),1,v,1)).join('')+'</row>'],imagenes=[],ir=[];
 let alturaAcumuladaPx=Math.floor(34*4/3); // alto del encabezado
 for(let i=0;i<rows.length;i++){
  comprobar(signal);const row=rows[i],f=i+2,vals=['',row.guia,row.pdv,...campos.slice(1).map(k=>row[k])];
  const lineas=Math.max(...vals.map((v,j)=>s(v).split(/\r?\n/).reduce((n,l)=>n+Math.max(1,Math.ceil(l.length/Math.max(1,widths[j]-3))),0)));
  const alto=Math.min(409,Math.max(82,lineas*13+9));
  filas.push('<row r="'+f+'" ht="'+alto+'" customHeight="1">'+vals.map((v,j)=>celda(col(j),f,v,2)).join('')+'</row>');
  zip.file('xl/media/image'+(i+1)+'.png',pngBase64(row.imagen),{base64:true});
  imagenes.push(anclaImagen(i,f,alturaAcumuladaPx));alturaAcumuladaPx+=Math.floor(alto*4/3);ir.push(['rId'+(i+1),'image','../media/image'+(i+1)+'.png']);
  if(i%40===39){onProgress(i+1,rows.length);await pausa();}
 }
 zip.file('xl/worksheets/sheet1.xml',xmlDoc('<worksheet xmlns="'+NS+'" xmlns:r="'+R+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>'+widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+filas.join('')+'</sheetData><autoFilter ref="A1:'+col(h.length-1)+(rows.length+1)+'"/><drawing r:id="rId1"/></worksheet>'));
 zip.file('xl/worksheets/_rels/sheet1.xml.rels',rels([['rId1','drawing','../drawings/drawing1.xml']]));
 zip.file('xl/drawings/drawing1.xml',xmlDoc('<xdr:wsDr xmlns:xdr="'+D+'" xmlns:a="'+A+'" xmlns:r="'+R+'">'+imagenes.join('')+'</xdr:wsDr>'));
 zip.file('xl/drawings/_rels/drawing1.xml.rels',rels(ir));
 onProgress(rows.length,rows.length);comprobar(signal);const bytes=await zip.generateAsync({type:'uint8array',compression:'DEFLATE',compressionOptions:{level:3}});comprobar(signal);return bytes;
}
const W=841.89,H=595.28,M=22;
const anchos=[75,75,65,82,86,74,118,110,112.89];
function envolverLegible(text,font,size,width){
 const res=[];
 for(const linea of s(text).split(/\r?\n/)){
  let actual='';
  for(const palabra of linea.split(/ +/)){
   const candidato=actual?actual+' '+palabra:palabra;
   const segmentos=envolverTexto(candidato,font,size,width);
   if(segmentos.length===1){actual=candidato;continue;}
   if(actual){res.push(actual);actual='';}
   const trozos=envolverTexto(palabra,font,size,width);
   res.push(...trozos.slice(0,-1));actual=trozos[trozos.length-1];
  }
  res.push(actual);
 }
 return res;
}
const colorTexto=rgb(.09,.13,.20),borde=rgb(.60,.65,.72),fondo=rgb(.88,.92,.96);
export async function crearPdfDetalle(pdv,rows,{principal='COMENTARIO ADMINISTRADOR',portada=null,signal,onProgress=()=>{}}={}){
 const doc=await PDFDocument.create(),reg=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 doc.setTitle('Detalle de guías seleccionadas - '+pdv);
 let page,y;const headers=encabezados(principal);
 const texto=(p,t,x,yy,size,font=reg,c=colorTexto)=>dibujarTexto(doc,p,t,x,yy,size,font,c);
 const caja=(p,x,top,w,h,fill)=>p.drawRectangle({x,y:top-h,width:w,height:h,borderColor:borde,borderWidth:.5,...(fill?{color:fill}:{})});
 if(portada){comprobar(signal);const imagen=portada.startsWith('data:image/png')?await doc.embedPng(portada):await doc.embedJpg(portada);const p=doc.addPage([W,H]),scale=Math.min((W-2*M)/imagen.width,(H-2*M)/imagen.height);p.drawImage(imagen,{x:(W-imagen.width*scale)/2,y:(H-imagen.height*scale)/2,width:imagen.width*scale,height:imagen.height*scale});}
 async function nuevaPagina(){
  comprobar(signal);page=doc.addPage([W,H]);y=H-M;
  await texto(page,'Gestión de guías · detalle seleccionado',M,y-11,13,bold);
  y-=22;await texto(page,'PDV: '+pdv+' · '+rows.length+' guías seleccionadas',M,y-8,10,bold);y-=17;
  let x=M;for(let j=0;j<headers.length;j++){const w=anchos[j];caja(page,x,y,w,34,fondo);const ls=envolverLegible(headers[j],bold,7,w-8);for(let k=0;k<ls.length;k++)await texto(page,ls[k],x+4,y-9-k*8,7,bold);x+=w;}y-=34;
 }
 await nuevaPagina();
 for(let i=0;i<rows.length;i++){
  comprobar(signal);const row=rows[i],qr=await doc.embedPng(row.imagen);
  const lines=campos.map((k,j)=>envolverLegible(s(row[k]),j===0?bold:reg,7,anchos[j+1]-8));
  const max=Math.max(...lines.map(l=>l.length));let desde=0;
  while(desde<max){
   if(y-M-17<76)await nuevaPagina();
   const disponibles=Math.floor((y-M-17-9)/9),hasta=Math.min(max,desde+disponibles),alto=Math.max(75,(hasta-desde)*9+9);
   let x=M;caja(page,x,y,anchos[0],alto);page.drawImage(qr,{x:x+(anchos[0]-68)/2,y:y-72,width:68,height:68});x+=anchos[0];
   for(let j=0;j<lines.length;j++){
    const w=anchos[j+1];caja(page,x,y,w,alto);
    for(let k=desde;k<hasta&&k<lines[j].length;k++)await texto(page,lines[j][k],x+4,y-9-(k-desde)*9,7,j===0?bold:reg);
    if(desde&&j===0&&lines[j].length<=desde)await texto(page,'(Continuación)',x+4,y-9,6,reg);
    x+=w;
   }
   y-=alto;desde=hasta;
  }
  if(i%12===11){onProgress(i+1,rows.length);await pausa();}
 }
 const paginas=doc.getPages();for(let i=0;i<paginas.length;i++)await texto(paginas[i],'Página '+(i+1)+' de '+paginas.length,W-M-95,11,7);
 onProgress(rows.length,rows.length);comprobar(signal);const bytes=await doc.save();comprobar(signal);return bytes;
}
function nombreSeguro(v){return s(v).trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/,'').slice(0,75)||'SIN_PDV';}
export async function generarZipDetalle(rows,opts={}){
 const {signal,onProgress=()=>{}}=opts,groups=new Map(),zip=new JSZip(),nombres=new Set();
 for(const row of rows){const pdv=s(row.pdv)||'SIN PDV';if(!groups.has(pdv))groups.set(pdv,[]);groups.get(pdv).push(row);}
 let i=0;for(const [pdv,filas] of groups){
  comprobar(signal);let nombre=nombreSeguro(pdv);if(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(nombre))nombre='PDV_'+nombre;
  const base=nombre;let n=2;while(nombres.has(nombre.toUpperCase()))nombre=base+'_'+n++;nombres.add(nombre.toUpperCase());
  const carpeta=zip.folder(nombre),progreso=(format)=>(done,total)=>onProgress({pdv,format,done,total,index:i+1,count:groups.size});
  progreso('PDF')(0,filas.length);carpeta.file('Detalle_'+nombre+'.pdf',await crearPdfDetalle(pdv,filas,{...opts,onProgress:progreso('PDF')}));
  progreso('Excel')(0,filas.length);carpeta.file('Detalle_'+nombre+'.xlsx',await crearExcelDetalle(filas,{...opts,onProgress:progreso('Excel')}));
  i++;await pausa();
 }
 comprobar(signal);onProgress({format:'ZIP',index:i,count:groups.size});const bytes=await zip.generateAsync({type:'uint8array',compression:'STORE'});comprobar(signal);return {bytes,pdvs:groups.size,total:rows.length};
}
