# EventLens · Política de privacidad / Privacy policy

Versión 1.0.0 · [English](#english)

## Español

EventLens ayuda a comprobar el marcaje de sitios que tienes autorización para probar. Funciona en tu perfil de Chrome, sin cuenta, servidor propio, telemetría ni publicidad. El desarrollador no recibe, vende ni comparte tus capturas. EventLens no cambia las solicitudes que el sitio envía a sus proveedores. Las prácticas de ese sitio siguen aplicando.

### Qué se procesa

Al pulsar el icono concedes acceso temporal a la pestaña. Chrome puede mostrar al proceso de la extensión la URL y el cuerpo de solicitudes compatibles de Amplitude y GA4, incluso en pausa. Podrían incluir información personal, identificadores, actividad, contenido del sitio o datos sensibles. Antes de decodificar o guardar eventos, EventLens verifica que la grabación esté activa y que la solicitud corresponda al origen y la pestaña elegidos. Si activas la opción de GTM, también lee entradas nuevas de la capa de datos de la página principal mientras hay una vista vinculada abierta.

Para inspeccionar eventos y validar el marcaje, se conservan el origen del sitio, el nombre del evento, proveedor, hora, metadatos técnicos, tipos de propiedades configuradas y valores simples permitidos (button_name, section, page, event_category, action y label). Los cuerpos originales no se guardan. El filtrado es imperfecto. Los nombres, orígenes y valores pueden revelar información personal. Usa datos de prueba y evita nombres sensibles.

### Duración y controles

- **Por pestaña.** En memoria se mantienen hasta 300 eventos recientes, el estado de captura, la posición de lectura, el plan y el flujo activos con sus resultados. Pausar detiene la captura y conserva el historial. Cerrar el panel deja activa la grabación de red. Limpiar borra el historial y reinicia los conteos, conservando las definiciones activas. Cambiar de origen, cerrar la pestaña o reiniciar Chrome descarta la sesión temporal.
- **En el perfil local.** Se guardan idioma, tema, intervalo de agrupación y si viste la guía. Puedes guardar definiciones de flujos y hasta 12 resúmenes de sesiones para compararlos. Los resúmenes incluyen etiquetas, nombres de eventos y propiedades, conteos, tipos y huellas HMAC de ciertos valores. La clave se guarda en el mismo perfil. Estas huellas permiten detectar cambios y no garantizan anonimato. Elimina los flujos desde Flujos y los resúmenes en Comparar. Al eliminar el último resumen también se elimina la clave. Desinstalar la extensión elimina su almacenamiento local.
- **Archivos y portapapeles.** Los planes que importas se leen en el navegador. Solo al elegir copiar o exportar se escribe en el portapapeles o se descarga un archivo. Revisa esos datos antes de compartirlos. Debes eliminar las copias por separado.

Para consultas, usa [GitHub Issues](https://github.com/mimarchant/eventlens/issues) sin incluir datos personales, URLs privadas ni capturas reales. Los mensajes allí pueden ser públicos.

## English

EventLens helps you check analytics on sites you are authorized to test. It works in your Chrome profile without accounts, a backend, telemetry or advertising. The developer does not receive, sell or share your captures. EventLens leaves the site's requests to its providers unchanged. The site's own data practices still apply.

### What is processed

Clicking the toolbar icon grants temporary access to that tab. Chrome can expose matching Amplitude and GA4 request URLs and bodies to the extension worker even while paused. They may include personal information, identifiers, activity, website content or sensitive data. Before decoding or storing events, EventLens checks that recording is on and the request matches the selected tab and origin. Enabling the GTM option also reads new entries from the top page's data layer while a linked view is open.

For inspection and validation, EventLens retains the site origin, event name, provider, time, technical metadata, configured property types and selected scalar values (button_name, section, page, event_category, action and label). Raw bodies are never saved. Filtering is imperfect. Names, origins and values can reveal personal information. Use test data and avoid sensitive labels.

### Retention and controls

- **Per tab.** Memory holds up to 300 recent events, capture state, read position, active plan and flow with their results. Pause stops capture and keeps history. Closing the panel leaves network recording active. Clear removes history and resets counts while retaining active definitions. Changing origin, closing the tab or restarting Chrome discards the temporary session.
- **Local profile.** EventLens saves language, theme, grouping interval and whether you saw the tour. You can save flow definitions and up to 12 session summaries for comparison. Summaries include labels, event and property names, counts, types and HMAC fingerprints of some values. The key stays in the same profile. These fingerprints help detect changes and do not guarantee anonymity. Delete flows under Flows and summaries under Compare. Deleting the last summary removes the key. Uninstalling removes extension storage.
- **Files and clipboard.** Imported plans are read in your browser. Clipboard writes and downloads occur when you choose to copy or export. Review the data before sharing. Delete those copies separately.

For questions, use [GitHub Issues](https://github.com/mimarchant/eventlens/issues) without personal data, private URLs or live captures. Posts there may be public.
