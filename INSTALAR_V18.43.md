# Gestión V18.43 · Atención desde el enlace de cierre

Los enlaces actuales siguen vigentes. El módulo funciona al validar el identificador, incluso con un cierre completo, en revisión o excluido. La cámara sigue siendo exclusiva del cierre diario.

## Instalación en orden

1. En Supabase, abre el proyecto de Gestión y el editor SQL. Requiere la instalación V16 con public.v16_call(text,jsonb), v16_private.profile() y el catálogo de comentarios de Gestión V2 (public.v16_gestion_v2_comentario_alcance). Si falta esta última función, instala primero supabase_gestion_v2_comentarios_catalogo.sql. Ejecuta 01_ATENCIONES_PDV.sql. Después ejecuta 02_PRUEBA_PDV.sql completo. La prueba crea tres avisos ficticios en una transacción y al final los revierte. Si falla, no publiques todavía el frontend.
2. Conserva la función cierre-evidencias existente. En PowerShell, desde la carpeta PENALIDADES-main descomprimida que contiene la carpeta supabase, despliega la nueva función con la CLI de Supabase usando una cuenta autorizada.

```powershell
npx supabase functions deploy pdv-atenciones --project-ref akultekodxqmmfchxviq --no-verify-jwt
```

   El enlace individual usa token e identificador en lugar de una sesión JWT. En cada consulta y atención la función valida ambos contra la acción identify del cierre y utiliza únicamente el PDV devuelto por ese servidor. Requiere las variables de servidor SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY. Nunca copies la clave de servicio en GitHub Pages ni en config.js.
3. En la raíz de GitHub Pages actualiza estos archivos juntos, manteniendo tu config.js y los demás módulos.

   - gestion-v2.html, bridge.js y process-worker.js
   - registro-cierre.html y registro-cierre.js
   - atenciones-pdv.css, atenciones-pdv.js, pdv-qr.js y QR-LICENSE.txt

4. Recarga la página de Gestión con Ctrl + F5. Vuelve a publicar Exportación de Guías desde Gestión V2 para inicializar el control de firmas y Empleado de entrega. Conserva el encabezado Estatus de firma. Las cargas realizadas desde versiones anteriores no activan el retiro automático. Las notificaciones guardadas antes de instalar el módulo se envían al volver a guardar la revisión con la casilla activa. No se publican comentarios antiguos en bloque.

## Uso y validación

- Selecciona una guía de brecha y otra de cola larga, escribe el comentario administrativo y guarda con «Notificar al PDV» marcado y el cierre de caso desmarcado. El aviso se dirige al PDV responsable de la guía. Comprueba su estado en Detalle con «Actualizar atenciones». Las respuestas aparecen junto al comentario de gestión.
- En el enlace de ese PDV valida el identificador y entra en «Por atender». Abre el repartidor, selecciona las guías y pulsa Atender. Se admite una selección de hasta 500 guías del mismo grupo y repartidor, también en Sin repartidor asignado. Una respuesta común se aplica a todas. Si alguna pertenece a cola larga, la respuesta es obligatoria. La atención individual también requiere confirmación.
- Las tarjetas reflejan los datos de la notificación. La antigüedad se calcula al consultar. Una guía con ambas categorías aparece en las dos y se atiende una sola vez. Una atención no modifica el cierre administrativo. El historial registra la hora de Perú y el PDV del enlace, sin identificar a una persona individual.
- Al actualizar la exportación en Gestión V2, las guías firmadas salen de pendientes y figuran como FIRMADA en Historial. Una guía ausente del archivo no se considera firmada. Revisa las listas abiertas con Actualizar. Si cambia el repartidor o categoría de un pendiente, vuelve a guardar la notificación para actualizar su tarjeta.
- Desmarcar la casilla y guardar o cerrar el caso retira un pendiente. Para volver a pedir atención tras una respuesta, desmarca y guarda, luego vuelve a marcar y guardar. El historial previo se conserva.
- Prueba en un segundo PDV que las guías del primero no figuren. Si se comparte un enlace, cualquier persona que también conozca el identificador puede operar como ese punto. Revoca el enlace si se difunde.
- Para la primera prueba de firma usa un entorno de prueba o la siguiente publicación real completa. No reemplaces la base de producción con un Excel de ejemplo.
