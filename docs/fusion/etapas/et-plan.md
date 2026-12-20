# ET — Integración de Tower Nexus: plan por tramos

Fecha: 2026-12-20 · Rama: `fusion/et-tower-nexus` (sobre `fusion/e11-integracion`, sin push) · Estado: **autorizada por la persona el 2026-12-20, antes que lo que resta de T2 de E11**
Origen: `/mnt/evol-dev/workspaces/evol-tower-rediseno/design/nexus-g3-r1/g4/` (demo estática validada por ti el 2026-12-08; datos ficticios; sin SSE ni build de Vite). Contrato de paridad: su `CONTRATO.md`. Contexto: el Tower heredado (`web/tower`) lleva marca Gentle y no puede ir en 0.1.0; la persona eligió Nexus (2026-12-20).

## Reglas
- Ninguna acción nueva de aprobar ni de avanzar fase; la espera genérica no se presenta como aprobación humana sin dato que lo demuestre.
- No se inventan datos: lo que el snapshot no trae no se simula en producción (los estados `rest/thinking/executing` de la demo son de presentación).
- Se conservan las fuentes de Nexus como referencia de solo lectura; se copia al repositorio solo lo que el paquete usa.
- Sin commit ni push sin que lo pidas.

## Tramos
| Tramo | Trabajo | Terminado cuando |
| --- | --- | --- |
| **ET1 Inventario y contrato** | Qué consume hoy `web/tower` (`main.ts`, `panels.ts`, `model.ts`, `types.ts`) y qué sirve `lib/tower-server.ts` (`api/events`, `api/sessions`, `api/action`, `api/artifact`, `api/memory/*`); mapa sala de Tower → sala Nexus; qué datos faltan para pensar/ejecutar/esperar; activos del paquete con procedencia y licencia; peso. Sin código | Matriz de paridad con estado por fila y decisiones planteadas |
| **ET2 Base de Vite sin Gentle** | Proyecto `web/tower` nuevo (TypeScript + Vite, CSP estricta, sin recursos externos) con tokens, tipografías y activos oficiales; marca Evol; textos es/en por la capa de traducciones; el servidor y sus nombres pasan a Evol | Build limpio; cero menciones a Gentle en `web/tower` y en lo que sirve el servidor |
| **ET3 Fachada y salas con datos reales** | Fachada, pisos y siete salas de Nexus alimentados por SSE y `api/sessions`; reconexión y aviso de desconexión; proyectos y pisos reales; selección por `sessionId` | Recorrido fachada → piso → sala → fachada con sesiones reales o de un servidor de pruebas |
| **ET4 Funciones del Tower original** | Tareas y bloqueos, orquestador y subagentes, alta de piso, conversación e intercom, artefactos, biblioteca Engram, consumo por modelo, permisos y revisión, recorrido guiado, atajos `T`, `N`, `Alt+1…9`, `Ctrl/Cmd+1…9` | Cada fila de la matriz de paridad en «cumple» o «descartada por ti» |
| **ET5 Verificación** | Pruebas existentes de Tower en verde (`tower-server`, `tower-actions`, `tower-snapshot`, `tower-web-echo`…); `verificar-g4` adaptado contra la versión integrada; contraste, CSP, axe, reduced-motion, móvil y escritorio en claro y oscuro | Evidencia reproducible; límites declarados (lector de pantalla manual y auditoría independiente son actos tuyos) |
| **ET6 Empaquetado y cierre** | Solo los activos usados entran al paquete (≈0,6 MB de ~17 MB); `verify-package-files` y `prepack` actualizados; avisos de licencias de los activos; informe con trazabilidad | Tarball con Tower Nexus; cierre pendiente de tu aprobación |

## Decisiones que necesitaré de ti (se plantean al cerrar ET1)
1. **Espera humana:** hoy el snapshot solo trae `waiting?: true`. ¿Se añade un campo al servidor para distinguir aprobación de pregunta (cambia el contrato y sus pruebas), o se muestra «espera de intervención» genérica?
2. **Sprite de alerta:** no existe el sprite final con ojos ámbar; ¿se mantiene el frontal con señal ámbar externa?
3. **Funciones a descartar:** si alguna función del Tower original no debe estar en 0.1.0.
4. **Activos:** confirmar que los de `brand/` e `identidad/` pueden distribuirse bajo MIT con marca Evol.

## Efecto en E11
T4–T6 de E11 (dependencias, avisos, SBOM, tarball E2E, matriz de 3 SO) esperan a ET6 porque el tarball incluye Tower. T2 de E11 continúa sin tocar Tower.

## ET1 — hecho (2026-12-20): inventario y contrato (sin código)

Método: lectura de `web/tower/src/*`, `lib/tower-*.ts`, `extensions/gentle-tower.ts` y de Nexus G4 (`modelo.json`, `arquitectura.json`, `index.html`, `CONTRATO.md`, `README.md`, `evidence/`). No se ejecutó nada ni se copió ningún archivo.

### A. Lo que hoy es Tower (se reemplaza la vista, **no** el servidor)
| Pieza | Estado | Qué pasa con ella |
| --- | --- | --- |
| `web/tower/src` (1.384 líneas TS): `main.ts` (SSE, atajos, tour), `panels.ts` (Markdown, intercom, artefactos, Engram, alta de piso, «la barra»), `model.ts` (agrupación y estados), `scene.ts` + `art.ts` (dibujo procedural con **PixiJS**), `tour.ts`, `types.ts` | Marca Gentle en 5 archivos; textos fijos en inglés; escena en canvas | La escena (`scene.ts`, `art.ts`, PixiJS) se sustituye por la de Nexus (SVG/HTML). `model.ts`, `types.ts` y la lógica de `panels.ts`/`main.ts` **se reutilizan** adaptadas |
| `lib/tower-server.ts` (234 líneas) | Contrato: token en la ruta, `GET api/sessions`, `GET api/events` (SSE, sondeo 700 ms), `POST api/action`, `GET api/artifact`, `GET api/memory/search\|review`, estático | **Se conserva el contrato.** Solo cambian nombres y textos de marca |
| `lib/tower-actions.ts` | Acciones cerradas: `message`, `cancel-helper`, `permission`, `review`, `new-floor` (ninguna aprueba ni avanza fase) | Sin cambios de contrato |
| `lib/tower-snapshot.ts`, `tower-hub.ts`, `tower-presence.ts`, `tower-launch.ts`, `tower-open.ts`, `extensions/gentle-tower.ts` | `TowerSnapshot` v1; mensajes y archivos temporales con «Gentle Tower» / `gentle-tower-floor-` | Rebrand de nombres visibles; el comando `/gentle:tower` pasa a nombre Evol |
| Pruebas que tocan Tower | `tower-server`, `tower-actions`, `tower-snapshot`, `tower-pack`, `tower-open`, `tower-presence`, `tower-artifacts`, `tower-web-echo`, `tower-web-hover`, `built-web-guard`, `gentle-tower`, `gentle-shell-launcher-tower`, `main-channel` | Las de servidor deben seguir en verde sin cambio; `tower-web-hover` y `built-web-guard` miran la escena actual y se reescriben |

### B. Lo que es Nexus G4 (se reutiliza como diseño, no como código)
Demo estática de 240 archivos (17 MB): `index.html` + `edificio.js/css` + `studio.js/css` (vista interior), `exterior/` (fachada de 1, 2, 5 y 8 pisos), `modelo.json` y `arquitectura.json` (geometría), `assets/` (capas de Cutaway y Atrium, 5 fotogramas de puerta), `identidad/` (Manrope y Atkinson con sus licencias, logotipo, `front.png` de Buddy). Datos ficticios, textos es/en propios, **sin servidor, sin SSE, sin Vite**. Peso del conjunto útil estimado en producción: ~1,4 MB (assets 588 K + identidad 280 K + exterior/assets 544 K); el resto (`evidence`, `artcraft`, `motion`, scripts `verificar-*`) es evidencia, no producto.

### C. Mapa de salas (7 ↔ 7)
| Sala del Tower real (`RoomId`) | Sala Nexus | Qué la ocupa hoy (`model.ts`) |
| --- | --- | --- |
| `map` | `planeacion` | fases `authorizing`, `exploring`, `deciding`, `planning`; helpers `explore` |
| `workshop` | `taller` | `implementing`; helpers `worker`; piso en «espera» |
| `lab` | `laboratorio` | `checking`; helpers `verify` o tests |
| `review` | `revision` | helpers `review*` / `jd-*` |
| `engram` | `biblioteca` | `researching`; búsqueda en memoria |
| `engine` | `motor` | «tu cuenta» (barra) |
| `lounge` | `descanso` | piso terminado o helper inactivo |
**Brecha:** las fases del flujo evol (briefing, spec, plan, build, qa, retro) llegan a Tower por el alias de `gentle_odd_phase` (D55); el mapa de arriba usa las fases ODD heredadas. Hay que decidir si Tower mapea también las fases evol (no inventar: solo si el snapshot las trae).

### D. Matriz de paridad (qué debe quedar en 0.1.0)
Las 15 filas de `CONTRATO.md` más lo que mide este inventario:
| Capacidad | Origen en el código actual | En Nexus G4 | Trabajo |
| --- | --- | --- | --- |
| Proyectos, pisos y cambios en vivo | `main.ts`, `model.groupProjects` | Pisos ficticios 1/2/5/8 | SSE + `api/sessions`; identidad por `sessionId`; agrupar por `project.cwd` |
| Tareas, progreso, bloqueos, omitidas | `model.todoProgress/openTodos` | 3 tareas ficticias | Todos los estados |
| Orquestador y subagentes | `scene.ts`, `model.helperRoom` | 1 Buddy por piso | Varios agentes, `lastStep`, selección |
| Salas clicables | `scene.ts` `roomAction` | 7 salas, teclado | Mapa C |
| Biblioteca Engram | `panels.openLibrary` | Búsqueda ficticia | `api/memory/*`, errores, vacíos |
| Alta de piso | `panels.openNewFloor` | No existe | Formulario y `POST new-floor` |
| Conversación (intercom) | `panels.renderIntercom`, `model.sentMessage/echoTurn/settleOutbox` | Última actividad ficticia | Chat real con eco |
| Artefactos y diagramas | `panels.openArtifacts`, `mermaid` | Sin visor | `api/artifact` y Mermaid (dependencia, CSP) |
| Consumo y contexto | tarjetas de piso | Fixture mínimo | Panel de consumo por modelo |
| Cancelar ayudante, permisos, revisión | acciones | Sin acciones | Acciones existentes |
| «La barra» (cuenta) | `panels.openTab` | No existe | Rehacer sin marca «Gentleman Club» |
| Recorrido guiado | `tour.ts`, `main.ts` | 4 pasos | Contenido nuevo |
| Atajos `T`, `N`, `Alt+1…9`, `Ctrl/Cmd+1…9`, `?`, `Esc` | `main.ts` | Salas, vistas, `M`, `V`, `?` | Unificar sin conflictos |
| Sin conexión | aviso en `index.html` | Escenario simulado | Estado SSE real y antigüedad |
| Idioma y accesibilidad | inglés fijo | es/en, axe, reduced-motion | Capa de traducciones del producto |
| Producción | Vite + Pixi | HTML/CSS/JS locales | Vite sin Pixi, CSP estricta |

### E. Datos que el snapshot **no** trae (no se inventan)
`waiting?: true` no distingue aprobación de pregunta; no hay estados «pensando/ejecutando» (la demo los controla a mano); la fase evol solo llega por el alias ODD. Un campo nuevo exigiría tocar `lib/tower-snapshot.ts`, `tower-server.ts` y sus pruebas.

### F. Decisiones que necesito de ti antes de ET2
1. **Estados de Buddy:** ¿se derivan de lo que ya existe (fase + tareas + ayudantes, como hoy en `model.ts`) y la espera se muestra como «espera de intervención» genérica? Propuesta: **sí**, sin campo nuevo; así el contrato del servidor no cambia.
2. **Fases evol en Tower:** ¿mapeo las fases del flujo evol a las salas (briefing→planeacion, spec→planeacion, plan→planeacion, build→taller, qa→laboratorio, retro→descanso) cuando el snapshot las trae? Propuesta: **sí, solo como alias**, sin romper el mapa ODD.
3. **Funciones del Tower original a conservar:** propuesta: **todas** las de la tabla D salvo «la barra» (cuenta/recibo), que tiene tema de club; ¿la sustituyo por un panel de consumo y la cuenta de modelos?
4. **Mermaid:** hoy el visor de diagramas lo usa (dependencia pesada, CSP). Propuesta: **conservarlo** (la Tower actual y `tower-redisenado` lo tienen).
5. **Activos:** Nexus usa tipografías con licencia propia (Manrope, Atkinson: licencias incluidas), logotipo y `front.png` de Buddy de tu marca. ¿Confirmas que pueden distribuirse en el paquete MIT con la marca Evol?
6. **Nombre del comando de Tower:** hoy `/gentle:tower`; propuesta `/evol-tower` (coherente con `/evol-*`).

## Decisiones de la persona tras ET1 (2026-12-20)
Aprobadas todas: (1) estados de Buddy derivados de fase + tareas + ayudantes, la espera como «espera de intervención» genérica, sin campo nuevo; (2) fases evol como alias hacia salas; (3) conservar todas las funciones, y «la barra» se sustituye por un panel de consumo y modelos; (4) conservar Mermaid; (5) Manrope, Atkinson, logotipo y sprite de Buddy pueden distribuirse en el paquete MIT con marca Evol; (6) comando `/evol-tower`.

## ET2 — hecho (2026-12-20): base de `web/tower` sin Gentle ni Pixi
- **Retirado:** todo el `web/tower/src` heredado (escena PixiJS, `art.ts`, `scene.ts`, `panels.ts`, `tour.ts`, estilos con marca Gentle) y la dependencia `pixi.js` (el lock queda sin Pixi: −81 líneas).
- **Nuevo:** `web/tower/src/{main,model,types,i18n,style.css}` + `lang/{es,en}.ts`; `index.html` con CSP estricta (`style-src 'self'`, sin `unsafe-inline` ni `unsafe-eval`); fuentes Manrope y Atkinson con sus licencias y logotipo en `public/identidad/`; paquete `evol-tower-web` (solo `mermaid` como dependencia; sin uso aún, llega en ET5).
- **Conservado tal cual:** el contrato del servidor (SSE `api/events`, token en ruta, acciones cerradas) y la lógica pura de `model.ts` (agrupación, tareas, eco del chat). `model.ts` ahora usa las siete salas de Nexus y las fases evol como alias (D55).
- **Vista de esta etapa:** idioma (es/en, por defecto el del navegador, si no español), tema claro/oscuro, aviso sin conexión y una lista de pisos en vivo. Sin edificio todavía (ET3).
- **Rebrand:** «Gentle Tower» → «Evol Tower» en `lib/tower-*.ts`, `extensions/gentle-tower.ts`, launcher, scripts y pruebas; comando `gentle:tower` → `evol-tower` (la lista de comandos RPC de escritorio lo sigue). Quedan `GENTLE_TOWER_HOME`, `~/.gentle-shell/tower` y el nombre del archivo `extensions/gentle-tower.ts` para el renombrado gradual.
- **Pruebas:** `tower-web-hover` se elimina (probaba la escena Pixi retirada); se añade `tests/tower-web.test.ts` (paridad es/en, locale, mapa de salas y fases, cero «gentle/pixi» en `web/tower`, CSP). Verdes: las 13 pruebas de Tower y `main-channel` (27+34), `built-web-guard`, `verify-package-files`, `typecheck`, build de Vite (5,8 kB de JS).
- **Pendiente de ET3:** edificio Nexus (fachada y piso interior), salas clicables, Buddy, paneles. Atajos, chat, artefactos, consumo y alta de piso en ET4–ET5; accesibilidad y auditoría en ET6.

## ET3 — hecho (2026-12-20): piso Nexus con datos reales
- **Piso interior (cutaway) vivo:** 26 capas PNG y la puerta en `web/tower/public/nexus/`, geometría tipada en `src/nexus/cutaway.ts` (de `modelo.json`), proyección y puntos de pie en `space.ts`, dibujo SVG en `floor.ts`, ocupantes en `occupants.ts` (orquestador por fase, ayudantes por rol, espera marcada con punto ámbar).
- **Datos reales:** SSE `api/events`, selección por `sessionId` (no por número de piso), proyectos por `project.cwd`; aviso de sin conexión a los 4 s.
- **Salas:** clic en el dibujo (de píxel a sala por geometría), siete botones con recuento, teclas `1`–`7` y `Esc`, panel con ocupantes, tareas de la sesión y costo.
- **Servidor:** `lib/tower-server.ts` ahora sirve `.ttf` y `.txt` (las fuentes salían como `octet-stream`).
- **Verificado en el navegador** con el servidor real y sesiones ficticias: dos pisos, sala Taller con espera, clic en Planeación (muestra al explorador), tecla `5` + Enter abre Revisión.
- **Pruebas:** `tower-web` pasa a 8 (proyección ida y vuelta, ancla dentro de su sala, tres ocupantes en tres sitios, ocupantes por fase/rol, existencia de todas las capas). Verdes también `tower-server`, `tower-web-echo`, `built-web-guard`, `tower-pack`, `verify-package-files` y `typecheck` (solo el error previo permitido).
- **Lo que NO se hizo:** fachada exterior de varios pisos (queda la barra de pisos; `exterior/` no se portó), Buddy caminando entre salas y animación de puerta, variante Atrium, vista plano. Estados de tareas sin traducir (`in_progress`…): ET4. `public/` pesa 452 KB (fuentes incluidas).

## ET4 — EN CURSO, sin terminar (2026-12-20, corte por límite de uso)
**Estado del árbol: NO compila ni pasa `typecheck`** hasta cerrar lo que falta (los paneles nuevos usan claves i18n que aún no existen).
- **Escrito, sin probar:** `web/tower/src/{api,dom,markdown}.ts`; `panels/{dialog,intercom,artifacts,library,newfloor,consumption}.ts`; `spend()` en `model.ts` (consumo por modelo, proyecto y sesión). Mermaid se renderiza como imagen `data:` para respetar la CSP sin `unsafe-inline`.
- **Falta:** (1) claves es/en de `lang/*.ts` (action.*, perm.*, helper.*, status.*, ic.*, art.*, kind.*, lib.*, shelf.*, nf.*, use.*, tour.*, close); (2) `panels/tour.ts` (5 pasos, «no volver a mostrar», abre sola la primera vez); (3) en `main.ts`: barra de acciones (Hablar, Artefactos, Biblioteca, Nuevo piso, Consumo, Ayuda, Revisión nativa, selector de permisos con subir/bajar), ayudantes en el panel de sala con «detener» en dos pasos, aviso de piso básico, `refreshIntercom` en cada render, atajos `T`, `N`, `?`, `Alt+1…9`, `Ctrl/Cmd+1…9`; (4) CSS de diálogos y paneles (sin estilos en línea); (5) pruebas de `renderMarkdown`, `spend`, `groupByShelf`; (6) build, `typecheck`, verificación en el navegador y sección «ET4 — hecho».

## ET4 — hecho (2026-12-20)
(Sustituye a la nota «EN CURSO» de arriba.)
- **Funciones recuperadas:** conversación con el piso (eco de envío y fallos visibles, Markdown escapado), artefactos (documentos, imágenes y diagramas Mermaid), biblioteca Engram de solo lectura, alta de piso (una petición a la vez), consumo por modelo/proyecto/sesión, permisos (bajar aplica, subir se confirma en la terminal), revisión nativa (etiqueta D37), detener ayudante en dos pasos, aviso de piso básico sin acciones, recorrido guiado de 5 pasos (se abre solo la primera vez; «no volver a mostrar»). «La barra» se sustituyó por el panel de consumo (decisión 3).
- **Atajos:** `T` hablar, `N` piso nuevo, `?` ayuda, `1`–`7` salas, `Alt+1…9` proyectos, `Ctrl/Cmd+1…9` pisos, `Esc` cierra. Ninguna acción aprueba ni avanza fase (el contrato del servidor no cambió).
- **Diálogos:** `<dialog>` nativo (foco atrapado y Esc de la plataforma); sin estilos en línea. Estados de tareas ya traducidos.
- **Mermaid y CSP:** el SVG entra como imagen `data:`. Con CSP estricta Mermaid emite avisos de consola («inline style bloqueado») de sus elementos temporales, pero el diagrama se dibuja bien (verificado). Se prefirió no abrir `unsafe-inline`.
- **Verificado en navegador** (servidor real, sesiones ficticias): tour inicial, barra de acciones, permisos, apertura de artefactos y diagrama.
- **Pruebas:** `tower-web` 10 (se añaden Markdown escapado y `spend`), más las de servidor; `typecheck` solo con el error previo permitido.
- **No verificado:** conversación enviada y recibida contra un agente real, biblioteca contra un Engram real, alta de piso real (abre terminal), detener ayudante real. Pendiente aún: fachada de varios pisos (ET3).

## ET5 — hecho (2026-12-20): verificación
- **Script reproducible:** `scripts/verify-tower-web.mjs` arranca el servidor real del Tower con sesiones ficticias y recorre la app compilada con Chromium. Herramientas opcionales detectadas en runtime (D8): `playwright-core`, `axe-core` y un Chromium, indicados con `TOWER_VERIFY_MODULES` y `TOWER_VERIFY_CHROMIUM`; no son dependencias del paquete. Comando: `node scripts/verify-tower-web.mjs --out <informe.json>` (con el `node` del sistema, v26; con Node 24.20.0 `playwright-core` se queda colgado en `require` en esta máquina, causa no investigada).
- **Resultado (PASS):** 4 vistas (1280×800 y 375×812 × claro/oscuro × es/en, con `prefers-reduced-motion`), **axe 0 violaciones en 24 estados** (WCAG 2 A/AA, 2.1 A/AA y buenas prácticas: edificio, panel de sala, conversación, biblioteca, consumo y recorrido), sin desbordamiento horizontal, teclado (`5` → Enter abre sala, `Esc` cierra y devuelve el foco, `Esc` cierra cada diálogo), aviso de sin conexión a los 4 s conservando los pisos, **cero peticiones externas**, CSP presente, sin errores de consola. Informe: `docs/fusion/evidencias/et5-tower-web.json`.
- **Defectos reales que la verificación encontró y se corrigieron:** faltaba un `h1` (axe `page-has-heading-one`); en móvil el selector de permisos, ancho por su opción más larga, desbordaba 86 px.
- **Excepciones declaradas:** los 404 de `/api/memory/*` (no hay Engram en la verificación; la app muestra su mensaje) y los avisos de CSP de los elementos temporales de Mermaid. Solo esas rutas pueden dar 404.
- **Pruebas existentes de Tower:** verdes (`tower-web`, `tower-server`, `tower-actions`, `tower-snapshot`, `tower-web-echo`, `tower-open`, `tower-presence`, `tower-artifacts`, `gentle-tower`, `built-web-guard`, `tower-pack`).
- **NO cubierto (actos tuyos o fuera de alcance):** lector de pantalla manual, auditoría independiente, diagramas Mermaid bajo axe, conversación/Engram/alta de piso contra servicios reales, fachada de varios pisos (ET3). `verificar-g4` de Nexus no se adaptó: sus 84 rutas y escenarios dependen de la demo (Buddy caminando, estados simulados), que no se portó.
