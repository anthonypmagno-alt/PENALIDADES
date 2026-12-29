# V18.44 · QR automático y notificación del encargado

## Actualizar desde la V18.43

1. En SQL Editor del proyecto de Gestión ejecuta el archivo completo 03_NOTIFICAR_ENCARGADO_V18_44.sql. Añade una función para el encargado. Requiere la instalación de 01_ATENCIONES_PDV.sql y el catálogo de comentarios de Gestión V2. Si no terminaste la prueba de V18.43, el archivo 02_PRUEBA_PDV.sql incluido contiene la corrección y comprueba el portal anterior.
2. Publica en la raíz de PENALIDADES los cinco archivos gestion-v2.html, bridge.js, registro-cierre.html, atenciones-pdv.js y atenciones-pdv.css. Mantén pdv-qr.js, config.js, process-worker.js y las funciones de V18.43.
3. Actualiza Gestión con Ctrl + F5 y vuelve a abrir el enlace habitual del PDV. No es necesario crear enlaces, desplegar de nuevo las Edge Functions ni recargar los Excel para esta actualización.

## Prueba de aceptación

- Con una cuenta de encargado, abre Detalle y pulsa Notificar al PDV en una guía pendiente. Revisa el punto, escribe un mensaje opcional y pulsa Enviar aviso. Para varias guías, marca las filas y usa Notificar al PDV en la barra de selección (hasta 500). Cada guía va al PDV responsable. La función consulta el detalle autorizado y comprueba el alcance, el estado y el PDV. Una guía inválida cancela el lote.
- Los avisos que ya están pendientes mantienen su mensaje original. Una nueva notificación de una guía atendida crea otro pendiente y conserva el historial. Notificar es independiente del comentario interno, del cierre administrativo y de la casilla de visibilidad del administrador. Consulta el estado en Actualizar atenciones.
- Valida el identificador en el enlace de cierre. En Por atender despliega el repartidor. El QR se dibuja al acercar cada tarjeta a la pantalla, sin botón adicional. Comprueba con un lector que el número coincide. También aparece en Historial.
- Verifica que Brecha admita atención sin comentario y que Cola larga lo exija. Comprueba que el encargado no pueda editar el comentario administrativo ni cerrar el caso y que otro punto no reciba el aviso.

Para instalar desde una versión anterior a V18.43, completa primero INSTALAR_V18.43.md y luego ejecuta la migración de esta versión antes de publicar el portal.
