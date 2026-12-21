// Tarjeta individual. Los datos y el QR se generan localmente, sin servicios externos.
import {matrizQrDetalle} from './detalle-pdv-deps.js?v=1830';

const W=1040, M=36, GAP=18, ANCHO=W-2*M;
const colores={fondo:'#edf2f7',blanco:'#ffffff',navy:'#183653',texto:'#172b40',muted:'#486581',borde:'#d2dce6',azul:'#e1ebf6',tipo:'#f0f5fc'};
const fuente=(tam,peso=400)=>peso+' '+tam+'px Arial, sans-serif';
const texto=(v,alternativa='—')=>String(v??'').trim()||alternativa;

// Respeta saltos explícitos y parte palabras largas sin perder caracteres.
function envolver(ctx,valor,ancho){
 const salida=[];
 for(const linea of String(valor).replace(/\r\n?/g,'\n').split('\n')){
  let actual='';
  for(const palabra of linea.split(/\s+/u).filter(Boolean)){
   const candidato=actual?actual+' '+palabra:palabra;
   if(ctx.measureText(candidato).width<=ancho){actual=candidato;continue;}
   if(actual){salida.push(actual);actual='';}
   if(ctx.measureText(palabra).width<=ancho){actual=palabra;continue;}
   for(const c of Array.from(palabra)){
    if(actual&&ctx.measureText(actual+c).width>ancho){salida.push(actual);actual='';}
    actual+=c;
   }
  }
  salida.push(actual);
 }
 return salida;
}
function medir(ctx,valor,ancho,tam,peso=400){
 ctx.font=fuente(tam,peso);return envolver(ctx,valor,ancho);
}
function escribir(ctx,lineas,x,y,tam,peso,color,interlineado){
 ctx.font=fuente(tam,peso);ctx.fillStyle=color;ctx.textBaseline='top';
 lineas.forEach((l,i)=>ctx.fillText(l,x,y+i*interlineado));
}
function panel(ctx,txt,x,y,w,h,relleno=colores.blanco){
 ctx.fillStyle=relleno;ctx.fillRect(x,y,w,h);
 if(txt){ctx.strokeStyle=colores.borde;ctx.lineWidth=2;ctx.strokeRect(x+1,y+1,w-2,h-2);}
}
function campo(ctx,titulo,valor,w,{relleno=colores.blanco,tam=28,alternativa='—'}={}){
 const p=22,tit=medir(ctx,titulo,w-2*p,20,700),ls=medir(ctx,texto(valor,alternativa),w-2*p,tam);
 const th=tit.length*25,lh=tam+9,alto=p+th+12+ls.length*lh+p;
 return {w,alto,dibujar(x,y,h=alto){panel(ctx,true,x,y,w,h,relleno);escribir(ctx,tit,x+p,y+p,20,700,colores.muted,25);escribir(ctx,ls,x+p,y+p+th+12,tam,400,colores.texto,lh);}};
}
function fila(ctx,campos,y){
 const h=Math.max(...campos.map(c=>c.alto));let x=M;
 for(const c of campos){c.dibujar(x,y,h);x+=c.w+GAP;}
 return y+h+GAP;
}
// Permite proporcionar un canvas local alternativo en pruebas; el navegador usa document.createElement.
export function renderizarTarjetaGuia(guia,principal='COMENTARIO ADMINISTRADOR',{crearCanvas=()=>document.createElement('canvas')}={}){
 if(!guia||!texto(guia.guia,''))throw Error('No hay número de guía para la tarjeta.');
 const canvas=crearCanvas();canvas.width=W;canvas.height=1;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('No se pudo crear la imagen en este navegador.');
 const qr=matrizQrDetalle(guia.guia),lado=246,qrX=W-M-lado,izq=qrX-M-36;
 const numero=medir(ctx,texto(guia.guia),izq,47,700);
 const pdv=medir(ctx,'PDV: '+texto(guia.pdv),izq,29,700);
 const altoIzq=30+18+numero.length*56+24+pdv.length*36;
 const altoCabecera=Math.max(lado+56,altoIzq+56);
 const mitad=(ANCHO-GAP)/2;
 const secciones=[
  [campo(ctx,'ENCARGADO',guia.encargado,mitad),campo(ctx,'EMPLEADO DE ENTREGA',guia.empleadoEntrega,mitad)],
  [campo(ctx,'DESTINO',guia.destino,ANCHO)],
  [campo(ctx,'TIPO',guia.tipo,mitad,{relleno:colores.tipo,tam:27}),campo(ctx,'ÚLTIMA ACTUALIZACIÓN Y ESCANEO MÁS RECIENTE',guia.actualizacion,mitad,{tam:27})],
  [campo(ctx,principal,guia.comentario,ANCHO,{alternativa:'Sin comentario'})],
  [campo(ctx,'COMENTARIO DE GESTIÓN · ENCARGADO',guia.comentarioGestion,ANCHO,{alternativa:'Sin comentario'})]
 ];
 const H=altoCabecera+M+secciones.reduce((a,f)=>a+Math.max(...f.map(c=>c.alto))+GAP,0)+M-GAP;
 if(H>12000)throw Error('La información es demasiado extensa para una sola imagen. Utiliza el PDF o el Excel para conservarla completa.');
 canvas.height=H;
 ctx.fillStyle=colores.fondo;ctx.fillRect(0,0,W,H);
 // Cabecera: identificación y QR con quiet zone de cuatro módulos como mínimo.
 panel(ctx,false,0,0,W,altoCabecera,colores.navy);
 let y=(altoCabecera-altoIzq)/2;
 escribir(ctx,['GESTIÓN DE GUÍAS'],M,y,24,700,'#bcd5ef',30);
 y+=48;escribir(ctx,numero,M,y,47,700,colores.blanco,56);
 y+=numero.length*56+24;escribir(ctx,pdv,M,y,29,700,'#d6e7f9',36);
 const qrY=Math.floor((altoCabecera-lado)/2);
 panel(ctx,false,qrX,qrY,lado,lado,colores.blanco);
 const escala=Math.floor(lado/(qr.size+8));
 if(escala<1)throw Error('El código de guía es demasiado largo para generar el QR.');
 const inicioX=qrX+Math.floor((lado-qr.size*escala)/2),inicioY=qrY+Math.floor((lado-qr.size*escala)/2);
 ctx.fillStyle='#000000';
 for(let r=0;r<qr.size;r++)for(let c=0;c<qr.size;c++)if(qr.get(r,c))ctx.fillRect(inicioX+c*escala,inicioY+r*escala,escala,escala);
 y=altoCabecera+M;for(const f of secciones)y=fila(ctx,f,y);
 return canvas;
}
