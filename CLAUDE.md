# LHGymApp

PWA personal para seguir rutinas de gimnasio (días, grupos musculares, ejercicios, series, superseries A+B, fallo, timer de descanso). Interfaz en español, pensada para usarse instalada en el celular, en vertical.

## Stack y estructura
- Sin build ni dependencias: HTML + CSS + JS vanilla.
- `index.html`: toda la app (~5100 líneas). CSS en el `<style>` principal y JS en el `<script>` principal, al final del archivo.
- `sw.js`: service worker con rutas relativas (la app vive en `/LHGymApp/`). La página se pide primero a la red (3 s de límite, si no, caché) y el resto es cache-first. **Igual subir `CACHE` (`gym-vNN`) en cada publicación** para refrescar los assets. Cuando el usuario dice "no veo el cambio", revisar esto primero.
- `sync.js`: sincronización con la compu y adaptaciones a la app Android (`LHNativa`: compartir archivos, imprimir). Se carga después del script principal. En la página publicada (https) no se activa.
- `compu/`: servidor de la compu (`servidor.mjs`, Node sin dependencias) y ventana con pestañas (`editor.html`): **App** (la misma app del celular, en un marco, servida en `/gym/` con `window.LHCompu`), Editar rutina, Celular y Copias. Se abre con `LHGym.bat`.
- `celular/`: proyecto Android (Capacitor). Usa los mismos archivos web: `npm run android` los copia. No editar `celular/www`.
- `pruebas/`: `node --test pruebas/sync.test.mjs` (lógica y servidor) y `android.mjs` (emulador, corre en GitHub).
- `manifest.json`, `icon.png`, `pelota.png`: assets de la PWA (el ícono/logo es la pelota).
- `mockup_*.html`, `preview_dashboard.html`, `sound_preview.html`: maquetas o pruebas sueltas, no forman parte de la app.

## Datos (localStorage)
- `gym_routine_structure_v8`: estructura de la rutina (con migraciones desde v3 a v7 en el arranque). Formato: lista de días `{dia, nombre, musculos, ejercicios: [{titulo} | {n, s, ...}]}`; los `{titulo}` son separadores de grupo muscular.
- `gym_data`: datos actuales por **nombre** de ejercicio (peso, reps, fallo, A+B, foto, `timerTime`, `completed` + `completedDia` = día donde se marcaron las series). `gym_logs`: último día finalizado por número de día. `gym_config`: ajustes (tema, acento, sonido del timer, `rotacion` = aviso de cambio de rutina). `gym_timer`: timer corriendo (incluye `dayIdx` para reabrir el día si el sistema cierra la app).
- `gym_history`: una entrada por día finalizado (`{id, fecha, dia, dayName, ejercicios:[...]}`, sin fotos). Alimenta Ajustes > Historial, el "Anterior / 🏆 récord" de cada card y el gráfico de progreso.
- Hay export/import de backup en JSON (`gym_backup_YYYY-MM-DD.json`, incluye el historial). El usuario a veces importa rutinas en JSON hechas a mano (también se acepta una rutina suelta como array): `normalizeRoutine` las valida/repara y antes de importar se descarga una copia (`gym_autobackup` para restaurar desde Ajustes). Si se cambia el formato de datos, hay que mantener la compatibilidad o agregar una migración. **Nunca perder datos del usuario.** Leer/escribir siempre con `readJSON`/`writeJSON` (avisan si la memoria se llena).
- Fotos de referencia: base64 en `gym_data` a 800 px. Ajustes muestra el espacio usado (~5 MB) y tiene "Optimizar fotos".

## Sincronización celular y compu
- El celular guarda todo localmente y sincroniza al abrir la app o volver al inicio, si encuentra la compu en el wifi. Nunca dentro de un día.
- Dos documentos con número de revisión: `rutina` y `personal` (data, logs, historial, config). La app de la compu es un vinculado más (sin código) y usa el mismo camino. Si `personal` cambió de los dos lados, `mezclar()` lo combina a partir de la última versión en común (marcar series le gana a solo mirar un día, que también guarda); solo se pregunta si el mismo dato cambió distinto, o si chocó la rutina. Lo descartado queda en Copias. Una app recién instalada nunca pisa a la compu.
- Cada día y ejercicio tiene un `uid` fijo: `acomodar()` lo usa para que pesos, ✓ e historial sigan a su día y ejercicio cuando la rutina cambia. Si se agrega un dato que dependa del número de día o del nombre, hay que sumarlo ahí.
- `gym_sync` (vínculo con la clave) no va en el backup.
- Los datos viven fuera del repo, en `C:\Users\horestein\LHGymDatos` (con `copias/`). **El repo es público: nunca subir datos ni la firma.**

## Correr y desplegar
- APK: lo compila `.github/workflows/apk.yml` (artefacto `LHGym`). La firma está en los secretos `LHGYM_KEYSTORE_B64` y `LHGYM_KEYSTORE_PASS`; tiene que ser siempre la misma o Android no deja actualizar. Desde Android 17 (`targetSdk` 37) la app pide el permiso "Dispositivos cercanos" al vincular (`RedLocalPlugin`): sin él no llega a la compu. La prueba corre en Android 15 y 17.
- Local: `python -m http.server 8082` (configurado en `.claude/launch.json` como `LHGymApp`).
- Producción: GitHub Pages desde `master`, en https://lucashorestein.github.io/LHGymApp/
- `C:\Users\horestein\Desktop\Apps\gym-deploy` es el proyecto viejo (antes en Netlify) del que salió este. **Los cambios se hacen solo en LHGymApp, no en gym-deploy.**

## Forma de trabajo (preferencias del usuario)
- Hablar en español rioplatense, con respuestas cortas y concretas.
- Cuando el pedido es ambiguo o dice "haceme preguntas", **preguntar antes de implementar**.
- En cambios visuales, si pide "mostrame como quedaría", **hacer primero un mockup/preview y esperar su OK** antes de tocar `index.html`.
- **Verificar en el navegador antes de decir que está listo**: viewport mobile, tema oscuro y claro, ejercicio simple y combinado A+B. Le molesta mucho que se le diga "listo" y no se vea el cambio, o que se rompa algo que funcionaba.
- Una rama por cambio (`fix/...`, `feat/...`), un PR contra `master`. Prefiere que Claude haga todo (commit, push, PR) y le pase el link para mergear.
- Commits en español con prefijo `feat:` / `fix:` / `chore:`.

## Reglas de diseño
- Textos en mayúsculas y minúsculas normales (no TODO EN MAYÚSCULAS), también en Ajustes.
- Color de acento elegible en Ajustes (default naranja `#e8722a`, `--accent` / `--accent-rgb`). Bordes de días, campos numéricos, botón Fallo activo, toasts, etc. usan el acento.
- Tema oscuro por defecto; tema claro "beige crema" opcional en Ajustes (no sigue al sistema). En claro todo debe ser legible (texto oscuro) y todas las cards de días del mismo color vainilla.
- Nombres de día y de ejercicio centrados; si son largos, pasan a 2 renglones centrados sin tapar los botones.
- Cards limpias, sin líneas separadoras internas; nada puede quedar cortado en el celular.
- Header dentro del día: oculto al bajar y visible al subir (hide on scroll), con el logo a la derecha.
- Press&hold sin selección de texto del navegador.

## Comportamiento clave
- **Días**: alta, edición, borrado y orden con drag&drop. La numeración se recalcula al borrar. Press&hold en un día: editar, marcar como finalizado eligiendo la fecha, desmarcar (desmarca también todas las series). El ✓ no vence (decisión del usuario).
- **Inicio**: solo los días 1, 2 y 3 (`MAIN_DAYS`) llevan número y rotan; el resto son opcionales (sin número, cards más bajas). Los días son independientes (el usuario los hace en cualquier orden): el día que toca es, entre 1, 2 y 3, el que hace más tiempo que no se hace o nunca se hizo (se resalta con "▶ Te toca hoy / Próximo" y debajo mantiene su ✓ con fecha); los finalizados muestran fecha y "hace N días". Si los días no entran sin cortarse, el inicio scrollea.
- **Rehacer un día**: si se finalizó en una fecha anterior, al entrar las series aparecen limpias (`completedAt` en `gym_data`); pesos, reps e historial quedan.
- **Dentro del día**: barra de progreso arriba ("N de M ejercicios"), card compacta (handle + A+B | nombre | 🕐 + ···) con "Objetivo" (el texto completo de la rutina: `s` y `p`) y la franja "Anterior" bajo el nombre. Si `s` no da un número ("3xMáx-2") las reps quedan vacías, y si está en segundos ("3x20s") el campo dice Segundos, y el descanso entre ejercicios como píldora.
- **Finalizar día**: botón siempre visible al final de la lista del día (reemplazó al flotante que pedía 5 ejercicios). Guarda la sesión en el historial.
- **Aviso de cambio de rutina**: banner en el inicio cada N semanas (Ajustes: No/6/8/10/12, default 8) con "Ya la cambié" / "En 1 semana". Importar una rutina con otros ejercicios reinicia el conteo.
- **Ejercicios / grupos musculares**: ABM y reordenamiento con press&hold + drag, con auto-scroll en los bordes.
- **Autoguardado**: los cambios dentro de un día se guardan al salir aunque no se toque "Guardar día".
- **Superserie A+B**: Fallo A, Fallo B o ambos, independientes. Con fallo, el campo de reps es un input normal (sin "F"). Sin fallo, solo checks de series.
- **Timer del ejercicio**: se elige el tiempo en un popup (presets + min/seg manuales con teclado numérico). Arranca solo al marcar una serie (si el ejercicio tiene tiempo configurado; reinicia en cada serie) y se detiene al completar el ejercicio, sin repetirse. Se puede ocultar con la X (no vuelve a arrancar solo en esa sesión). **No avanza a la siguiente card.** Hay un solo timer activo a la vez (`stopActiveTimer` antes de arrancar otro).
- **Timer de descanso entre ejercicios** (separador, normalmente 3 min): tiene play/reset visibles. Al completar la última serie, la pantalla hace scroll para mostrar el separador y la próxima card (si es el último ejercicio, no hace scroll).
- Los timers se calculan con `Date.now()` para que sigan bien con el teléfono bloqueado.
- El sonido de fin del timer es una campana de boxeo / estilo Rocky (Web Audio) y se puede activar o desactivar en Ajustes.
- Export de la rutina a PDF: solo los ejercicios que alguna vez se completaron.

## Probado y descartado (no volver a proponer)
- Recordatorio para tomar agua: no funciona con el teléfono bloqueado.
- Cronómetro: solo queda el timer.
- Botón "Iniciar hoy" / reset del día.
- Rediseño minimalista estilo "Tesla".

## Otros
- Hubo charlas sobre vender la app a gimnasios con un sistema de licencia de 30 días, gestionado por el gimnasio y sin intervención del usuario. Eso iba en un proyecto aparte, no en este.
