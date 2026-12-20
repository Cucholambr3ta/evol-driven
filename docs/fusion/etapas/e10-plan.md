# E10 — Setup, doctor y compatibilidad: plan por tramos

Fecha: 2026-12-19 · Rama: `fusion/e10-setup` (sobre `fusion/e9-skills`, sin push) · Requisitos: R12, R13, R21, R22 · Decisiones: D12, D16, D18, D20, D8, D53, D54
Autorizada por la persona el 2026-12-19. Contrato: `plan fusion v2.md` §E10. Criterio traspasado desde E2: **T20b** (setup sin el binario `gentle-ai`).

## Punto de partida
- `evol-driven doctor` (E4a–E8) ya informa del modo protegido (D54), de los agentes (E8) y del proyecto Engram (D51); lo que falta del plan: Node y Pi, proveedor, Git, proyecto, clave e integridad sin exponer secretos, herramientas opcionales, revisión nativa, esquemas y compatibilidad.
- `evol-driven setup` es el del shell heredado: aprovisiona un home de Pi ejecutando `gentle-ai install --agent pi` (binario descargado con confirmación). Hay que rehacerlo (D16/D18) sin depender de ese binario.
- Compatibilidad evol 0.5: hay piezas sueltas (alias `ODD_API`/`ODD_OBS`, `adopt.ts`, `backup-key`); falta comprobarlas juntas con un fixture 0.5 real.

## Tramos
| Tramo | Trabajo | Terminado cuando |
| --- | --- | --- |
| **T1 Inventario y brechas** | Tabla «exigido por el plan → existe hoy → evidencia → brecha» para doctor, setup y cada punto de compatibilidad; qué parte de `setup` heredado se conserva, se rehace o se retira. Sin código | Cada punto con estado; decisiones de diseño planteadas para tu visto bueno |
| **T2 Doctor completo y de solo lectura** | Todas las comprobaciones del plan, sin instalar, escribir ni descargar; verificaciones remotas solo explícitas; sin exponer secretos (clave: presencia, modo, integridad; nunca contenido). Prueba de **cero escrituras** (árbol del proyecto, home y configuración idénticos antes y después) | Doctor comprobado sin escrituras; salida `--json` estable |
| **T3 Setup nuevo** | Dry-run, plan de instalación, consentimiento, versiones fijadas, registro de cambios, idempotencia y recuperación ante instalación parcial; **sin `gentle-ai`** (T20b); herramientas opcionales solo ofrecidas con confirmación (D8) | Setup repetible; una interrupción a mitad se recupera; T20b cumplido |
| **T4 Compatibilidad evol 0.5** | Fixture de un proyecto 0.5 (`.evol/` con state, journal, gate-log, checkpoint, `evol.config.json` con `memory.wing`, ids `ODD_API`/`ODD_OBS`, topics odd) que se retoma sin perder historia; `EVOL_CONFIG_DIR` y claves de `~/.config/evol/keys` según la política de protección; avisos (no fallos) para lo que no migra | Fixture retomada; gate-log original verificado; avisos claros |
| **T5 Respaldo y recuperación (R22)** | `backup-key` ya existe: probar restauración end-to-end (clave perdida → restaurada → gate verifica), recuperación de `state.json` y de configuración, y qué se hace con efectos externos | Respaldo y recuperación comprobados con pruebas |
| **T6 Cierre** | Informe con trazabilidad, suite completa, límites declarados | Criterios «Terminado» del plan con evidencia; cierre pendiente de tu aprobación |

## Reglas que se mantienen
- Doctor **nunca** escribe, instala ni descarga. Setup nunca instala sin plan visible y consentimiento; nada de `--yes` para actos que otorgan confianza.
- Herramientas externas (gitleaks, semgrep, osv-scanner, promptfoo, Graphviz…): opcionales, detectadas en runtime, ofrecidas con confirmación (D8).
- Aprobar y avanzar de fase siguen siendo actos solo humanos; setup no los toca.
- Sin commit ni push sin que lo pidas.

## Decisiones que necesitaré de ti (se plantean al cerrar T1)
Qué del setup heredado (home aislado, `home import-pi`, companion packages, desktop/tower) se conserva en 0.1.0 y qué se retira junto con la infraestructura Gentle AI (D18), y si setup puede ofrecer instalar las herramientas de auditoría de skills (gitleaks, semgrep) con confirmación.

## T1 — hecho (2026-12-19): inventario y brechas (sin código)

### A. `evol-driven doctor` frente al plan (R12)
Hoy `doctor` (`lib/evol/cli.ts`, función `doctor`) hace 3 comprobaciones: modo protegido (D54), agentes (E8) y proyecto Engram (D51). Devuelve 0/1 y escribe solo en la salida.
| Exigido por el plan | Existe hoy | Brecha |
| --- | --- | --- |
| Node y Pi | No (el instalador heredado tiene sondas en `scripts/installer-probes.mjs`, no enlazadas al doctor) | Versión de Node (≥ 24, D7) y de Pi (fijada, D44) |
| Engram | Solo coherencia del proyecto (D51); no consulta el servidor | Servidor en `127.0.0.1:7437` según `GET /compatibility` (la lógica ya existe en `bin/gentle-shell.mjs`), `gentle-engram` presente; solo lectura |
| Proveedor | No | Hay proveedor y modelo configurados (sin llamar al modelo; sin mostrar claves) |
| Git | No | `git` disponible y estado del repositorio |
| Proyecto | Parcial (`findProjectRoot`) | Proyecto evol válido, esquema y `evol.config.json` válidos, fase y estado coherentes con el gate-log (`stateMatchesLog`) |
| Gate protegido | Sí (`protectedModeSupport`) | — |
| Clave e integridad sin exponer secretos | No | Presencia, modo de archivo e integridad de la cadena (`verifyGate`) y del ancla; **nunca el contenido** |
| Herramientas opcionales | No (hay `optional-tools.ts` en skills) | gitleaks, semgrep, osv-scanner, guarddog, promptfoo, Graphviz: presentes/ausentes/versión (D8) |
| Revisión nativa | No | Binario `gentle-ai` opcional presente o no, y si el sandbox permite usarla (T31) |
| Esquemas y compatibilidad | No | Versión de `state.json`, journal y config; alias y campos heredados detectados (T4) |
| **Doctor sin escrituras** | **No comprobado**: `loadContext` y las lecturas de Engram/skills podrían escribir | Prueba de cero escrituras (T2) |
Además `doctor` no tiene `--json`.

### B. `setup` heredado frente a D16/D18/T20b (R12)
`evol-driven setup` (en `bin/gentle-shell.mjs`, ~1.600 líneas con el instalador web y el bundled) hace: resuelve un **home de Pi aislado** (`--isolated` por defecto, `--link`, `--home`); descarga con confirmación el binario `gentle-ai` fijado y ejecuta `gentle-ai install --agent pi --scope global`, que instala los **paquetes complementarios** `npm:gentle-pi`, `npm:gentle-engram`, `npm:@juicesharp/rpiv-ask-user-question`, `npm:pi-web-access`, `npm:pi-btw` y corre `pi-engram init`; restaura persona/estado de Gentle AI y fuerza el tema; limpia fuentes (`pi remove`); levanta el Engram empaquetado; tiene `--dry-run` y `--check [--json]`, bloqueo de concurrencia, tiempo máximo, marca de propiedad del home y arranque automático en la primera ejecución.
| Exigido por el plan | Existe hoy | Brecha |
| --- | --- | --- |
| Dry-run | Sí (se reenvía a gentle-ai) | Hoy no muestra un plan propio: lo hace el binario |
| Plan de instalación + consentimiento | Solo la descarga de `gentle-ai` pide `[y/N]` | Plan propio visible (qué paquetes, versiones, dónde) y consentimiento antes de instalar |
| Versiones fijadas | `gentle-ai` fijado; los paquetes complementarios los resuelve gentle-ai | Versión exacta de cada paquete complementario en el repositorio |
| Registro de cambios | No (restaura archivos, no deja registro) | Registro append-only de lo instalado/cambiado |
| Idempotencia | Parcial (`--check`, marca de propiedad) | Comprobarla sin `gentle-ai` |
| Recuperación ante instalación parcial | Parcial (limpieza `pi remove`, restauración de persona/estado) | Estado de progreso y reanudación/limpieza propia |
| **Sin el binario `gentle-ai` (T20b)** | **No**: depende de él | Sustituir `gentle-ai install` por instalación propia de la lista fijada con el gestor de paquetes de Pi |
Piezas heredadas que no son del setup mínimo y arrastran a Gentle AI (decisión tuya, abajo): `home import-pi`, `upgrade`/canales, `desktop`, `tower`, `self-uninstall`, el instalador web (~7.700 líneas en `scripts/installer-*`, `bundled-*`), el arranque automático de la primera ejecución.

### C. Compatibilidad evol 0.5 (R13, D20)
| Punto del plan | Existe | Evidencia | Brecha |
| --- | --- | --- | --- |
| `.evol/` heredado (state, journal, gate-log) | Sí, el formato se porta tal cual | spike S8 (`docs/fusion/spikes/s8/fixture-v050/`: solo gate-log con clave de prueba, verificador independiente) | No hay un **proyecto 0.5 completo** retomado de punta a punta |
| `EVOL_CONFIG_DIR` | Sí (`paths.ts`, ruta de claves heredada) | `evol-gate-controller.test.ts` | Probar la precedencia con `EVOL_DRIVEN_CONFIG_DIR` y `~/.config/evol/keys` |
| `~/.config/evol/keys` | Sí: `ensureProjectKey` adopta la clave heredada (solo lectura) | `controller.ts` (`adoptedLegacy`) | Documentar la política de protección y probarla con el fixture |
| Alias `ODD_API` / `ODD_OBS` | Sí | `disciplines.ts` (`LEGACY_DISCIPLINE_IDS`), pruebas de config y agentes | — |
| **Aviso por `memory.wing`** | **No**: `config.ts` lo acepta e ignora en silencio | comentario en `config.ts:26` | Emitir un aviso (no fallo) en doctor/status |
| Checkpoint heredado | Sí, solo lectura | `work-doc.ts`, `continuity.ts` | Probarlo con el fixture |
| Topics `odd` | Sí, lectura | `memory/sync.ts` (`odd/<feature>/tasks`) | Probarlo con Engram simulado |
| Gate-log original | Sí (S8) | `verifyGate` sobre log heredado | Truncamiento no detectable en el formato (RN4); el ancla va fuera (E4a) |

### D. Respaldo y recuperación (R22)
`backup-key` (D53) existe y escribe una copia cifrada; **no hay prueba de restauración** (clave perdida → restaurada → el gate verifica) ni comando de restauración documentado, ni recuperación de `state.json` o de la configuración. Los efectos externos (Engram, archivos fuera del proyecto) no tienen procedimiento de recuperación.

### E. Decisiones que necesito de ti antes de T3
1. **Qué se conserva del setup heredado en 0.1.0.** Propuesta por defecto (revertible): conservar **home aislado/`--link`/`--home`**, **`setup`/`setup --check`/dry-run** y el Engram empaquetado, pero rehechos sin `gentle-ai`; **retirar** (a E11 o después) `home import-pi`, `upgrade` por canales, `desktop`, `tower`, `self-uninstall` y el instalador web, por ser infraestructura de Gentle AI (D18) sin relación con el flujo evol. Los dejo en pie hasta entonces sin tocarlos.
2. **Lista fija de paquetes complementarios** que `setup` instalará con `pi install`: propuesta `gentle-engram` (obligatorio: memoria), y **opcionales** con confirmación individual: `pi-web-access`, `@juicesharp/rpiv-ask-user-question`, `pi-btw`, `pi-intercom`, `pi-lens` (¿cuáles quieres como opcionales y cuáles retirar?).
3. **Herramientas de auditoría de skills** (`gitleaks`, `semgrep`): ¿`setup` puede **ofrecerlas** con confirmación (descarga de binarios verificados por hash) o solo indicar cómo instalarlas? Esto desbloquea la auditoría de las 64 skills de E9.

## T2 — hecho (2026-12-19): doctor completo y de solo lectura

**Código:** `lib/evol/doctor.ts` (nuevo, módulo de runtime), `lib/evol/cli.ts` (`doctor [--json]`, ahora asíncrono), `lib/evol/controller.ts` (`verifyGate(ctx, { readOnly })` y `keyStatus`), claves `doctor.*` en los catálogos es/en. Pruebas: `tests/evol-doctor.test.ts` (9).

**Comprobaciones** (cada una es una clave de catálogo + parámetros; `--json` entrega ambas y el mensaje traducido; salida 1 solo si algún estado es `fallo`):
| Id | Qué mira | Estados |
| --- | --- | --- |
| `node` | Node ≥ 24 (D7) | ok / fallo |
| `pi` | Versión del paquete de Pi frente al mínimo del peer (≥ 1.2.0) | ok / fallo / aviso (no encontrado) |
| `modo-protegido` | bubblewrap y user namespaces (D54) | ok / fallo |
| `engram` | `GET /compatibility` solo en loopback; una URL no local **no se consulta** | ok / aviso / info |
| `proveedor` | Nombre de proveedor y modelo del `settings.json` del agente; nunca credenciales | ok / aviso |
| `git` | Disponible, dentro de repositorio, árbol limpio (con `GIT_OPTIONAL_LOCKS=0`, sin refrescar el índice) | ok / info / aviso |
| `proyecto`, `agentes`, `memoria-proyecto` | Proyecto válido, techos de agentes (E8), proyecto Engram (D51) | ok / fallo |
| `clave`, `gate`, `estado-gate` | Dónde está la clave y si su modo es privado (**nunca su contenido**); cadena y ancla con verificación de solo lectura; estado frente al registro | ok / aviso / fallo |
| `herramientas` | Herramientas opcionales del catálogo de setup (D8); `*` marca las que una función exige | ok / aviso / info |
| `revision-nativa` | Binario opcional presente **y** sandbox disponible (T31) | ok / aviso / info |
| `compat-wing`, `compat-checkpoint` | Restos de evol 0.5 (`memory.wing`, `checkpoint.md`): avisos y notas, nunca fallos | aviso / info |

**Defecto previo hallado y corregido por la prueba de cero escrituras:** `verifyGate` adoptaba la clave de evol 0.5 (la **copiaba** al directorio del controlador y creaba `keys/` y `anchors/`) incluso desde caminos de solo lectura. Lo usaban `approvedSwitchOffs` (→ `agents list`, `status`, instalación de agentes) y `gateProblem` (verify). Ahora ambos verifican con `readOnly`: leen la clave heredada donde está. La adopción sigue ocurriendo solo en `approve`/`ensureProjectKey`. Antes de la corrección la prueba falló con exactamente esas tres escrituras.

**Evidencia:** `tests/evol-doctor.test.ts` (9 pruebas): instantánea de proyecto, controlador, carpeta de claves heredada y home idéntica antes y después (hashes y modos, también carpetas); el informe no contiene la clave en texto ni en JSON ni claves de API del agente; estados por caso (Node/Pi viejos, sin sandbox, clave ausente, modo abierto, registro alterado, restos 0.5); sonda de Engram contra un servidor loopback (200 JSON = contrato, 200 sin JSON y 500 = no, solo `GET /compatibility`, URL remota sin conexión); `versionAtLeast`. Los tests existentes de CLI, agentes, memoria, i18n, paquete y runtime siguen verdes; typecheck solo con el error previo de `evol-theme.test.ts`.

**Límites declarados (NO VERIFICADO o fuera de T2):**
- La presencia de `gentle-engram` y de `mem_save` se detecta dentro de la sesión (`hasWritableEngramTool`), no desde el CLI: doctor no lo afirma.
- Engram se prueba con un servidor simulado; el servidor real no se probó aquí (E11).
- El «contrato» de `/compatibility` se reduce a «responde 200 con JSON»; la comprobación fina del lanzador (`bin/gentle-shell.mjs`) no se duplica.
- Pi: se comprueba el mínimo del peer; el pin exacto de D44 aún no existe en el repositorio (se fija al empaquetar, E11).
- Una prueba (`evol-docs-read`) falló una vez en una pasada en serie y pasó 36/36 al repetirla: posible inestabilidad bajo carga, a vigilar en la suite completa.

## T3 — hecho (2026-12-19): setup nuevo sin `gentle-ai`

**Qué hace.** `evol-driven setup` ya no ejecuta `gentle-ai`: muestra un plan, pide consentimiento y corre `pi install npm:<paquete>@<versión>` con el Pi resuelto. Núcleo en `lib/evol/setup.ts`; el lanzador (`bin/gentle-shell.mjs`, `runSetupFlow`) solo aporta el cableado (Pi, entorno, `askYesNo`). Criterio **T20b** cumplido: la prueba del ejecutable real instala sin `GENTLE_SHELL_GENTLE_AI_BIN` y el registro de cambios no menciona `gentle-ai`.

**Paquetes fijados** (MIT verificada con `npm view` el 2026-12-19): `gentle-engram@0.8.0` (obligatorio) y opcionales `pi-web-access@0.49.0`, `pi-btw@0.11.0`, `pi-intercom@0.19.0`, `pi-lens@4.7.0`. No se ofrece `@juicesharp/rpiv-ask-user-question` (el producto ya trae `ask_user_question`; Pi rechaza dos proveedores). En instalación empaquetada `gentle-engram` lo gestiona la propia instalación (`managed`), así que el plan no lo duplica.

**Garantías.** Consentimiento: sí en terminal o `EVOL_DRIVEN_ACCEPT_DOWNLOADS=1` (sin ninguno, sale con 3 y no instala nada). `--dry-run` no escribe ni lanza nada. Éxito verificado releyendo `settings.json`, no solo el código de salida. Idempotente (segunda ejecución sin cambios y sin crecer el registro). Un fallo obligatorio conserva `.evol-driven-setup.json` y la siguiente ejecución lo completa. Herramientas de auditoría (semgrep vía `uv tool install`) solo en modo interactivo y con su propio sí; gitleaks solo se describe.

**Migración de pruebas heredadas (decisión tuya: «Migrar ahora»).** Se retiraron 37+ pruebas específicas de `gentle-ai` (persona, `managed_asset_digest`, restauración de `state.json`, retirada de rpiv/gentle-pi, pin 3.6.0, autorreparación del instalador, confirmación de descarga, `pi remove`) y 3 en `gentle-shell-bundled`/`standalone-config-home`; las de mecánica se adaptaron a un Pi simulado. Se añadieron 5 pruebas del ejecutable real (dry-run, sin consentimiento, instalación + repetición, `--with`, fallo y recuperación). Se eliminó el código muerto del lanzador (13 funciones de `gentle-ai` y constantes asociadas). `docs/readme-reference.md` reescrito en la sección `setup`. `NETWORK_ALLOWLIST` incluye `lib/evol/doctor.ts` (sondeo solo a loopback).

**Evidencia.** Archivos: `gentle-shell-bin` 133/133, `gentle-shell-bundled` 72/72, `gentle-shell-launcher` 236/236, `auto-provision` 10/10, `standalone-config-home` 16/16, `evol-setup` 9/9, `evol-doctor` 9/9. Suite completa: 12.636 pruebas, 12.522 pasan, 113 omitidas, **1 fallo** (`design-canvas-parts`: «Implement only this stays disabled…», interfaz de comentarios de Tower, ajena a setup): pasa 3/3 aislada, así que es inestabilidad bajo carga (se suma a las de E11). `check:runtime-modules` (166), `verify-package-files` y `typecheck` (solo el error previo de `evol-theme`) en verde.

**Límites declarados.** Setup real con un Pi real y con `npm` real no probado aquí (solo con Pi simulado). Las versiones están fijadas por `npm view`, sin verificar integridad en la instalación. `uv tool install semgrep` no está verificado por hash por nosotros. El «pin» de gentle-ai sigue como sello de versión de aprovisionamiento (`setup --check`) hasta E11. `doctor` no detecta `gentle-engram` desde la CLI. Engram real: E11.

## T4 — hecho (2026-12-19): compatibilidad con proyectos evol 0.5

**Qué se probó** (`tests/evol-compat-v050.test.ts`, 6 pruebas): un proyecto 0.5 completo montado en un directorio temporal: `evol.config.json` con `memory.wing` y los ids `ODD_API`/`ODD_OBS`, `.evol/state.json` (ciclo 3, ciclos 1 y 2 cerrados, `creadoCon` 0.3.2), `journal.jsonl`, `checkpoint.md` y el `gate-log.jsonl` real de evol 0.5.0 del spike S8 (4 entradas), con su clave de prueba solo en la ubicación 0.5 (`EVOL_CONFIG_DIR/keys`).

- **Carga:** el estado conserva ciclo e historial de ciclos; `ODD_API`/`ODD_OBS` resuelven a `OAPIDD`/`OBSDD` en memoria y el archivo del proyecto no se reescribe; `memory.wing` se acepta.
- **Gate original:** verifica con la clave adoptada; la siguiente aprobación encadena como entrada 5 y las 4 líneas originales quedan idénticas byte a byte.
- **Solo lectura:** `status`, `resume`, el journal y `doctor` no escriben ni un byte (hash de todo el árbol del proyecto y de la carpeta de claves 0.5 antes y después). El checkpoint 0.5 se lee tal cual.
- **Avisos, no fallos:** `doctor` da `aviso` por `memory.wing` e `info` por el checkpoint heredado; sin `wing` no hay aviso.
- **Claves:** `EVOL_CONFIG_DIR` > `XDG_CONFIG_HOME` > `~/.config/evol/keys` (prueba de precedencia).
- **Topics 0.5:** `odd/<feature>/tasks` se lee por el puerto de memoria, sin guardar nada; Engram inalcanzable da `null`, no error.

**Política de protección de la clave 0.5:** se **adopta** (copia al directorio del controlador, modo 0600) solo cuando una acción de escritura del controlador la necesita; las rutas de solo lectura (doctor, estado) la usan donde está y no copian nada. La carpeta 0.5 nunca se modifica.

**Límites:** el fixture reconstruye los formatos 0.5 a mano salvo el gate-log (real, de S8); no se ejecutó un proyecto 0.5 vivo de punta a punta con `evol 0.5`. El truncamiento final del gate-log heredado sigue sin ser detectable por el formato mismo (RN4): el ancla del controlador lo cubre desde la primera aprobación nueva (`anchored: false` hasta entonces). Los topics con Engram real quedan para E11.

## T5 — hecho (2026-12-19): respaldo y recuperación (R22)

**Brecha cerrada:** existía `backup-key` pero no había forma de restaurar. Ahora hay **`evol-driven restore-key <copia>`** (solo con terminal, frase oculta, sin `--yes`): descifra la copia, comprueba que es de este proyecto y que parece una clave del gate, **nunca sobrescribe una clave existente**, escribe con modo 0600 y atómicamente, y dice si la clave restaurada abre el registro firmado del gate (código de salida 1 si no).

**Defecto encontrado y corregido:** `backup-key` llamaba a `ensureProjectKey`, que **creaba una clave nueva si faltaba**. Con la clave perdida, un intento de respaldo fabricaba otra distinta y tapaba la pérdida. Ahora falla y apunta a `restore-key`. Los mensajes `gate.key_missing` y `doctor.key_missing` ya no mandan a `backup-key` para restaurar.

**Diario:** una línea a medio escribir (caída durante un append) hacía que `journalRead` lanzara y ocultara todo el diario. Ahora `journalScan` devuelve los eventos válidos y cuántas líneas están dañadas; el siguiente evento empieza en línea propia en vez de fusionarse con la rota; nada se reescribe. `doctor` avisa (`diario`, solo si hay daño).

**Pruebas** (`tests/evol-recovery.test.ts`, 6; `evol-cli` ajustada): clave perdida → restaurada → el gate verifica (misma clave byte a byte); restauración rechazada sin terminal, con frase errónea, con copia de otro proyecto, con archivo que no es copia y con clave presente, sin dejar clave a medias; `backup-key` sin clave no inventa otra; `state.json` alterado o roto se lee sin tocarse y se recupera poniendo el original; diario con línea rota; un registro de gate antiguo repuesto como vigente se rechaza (`rollback_short`).

**Recuperación por tipo de cambio (plan §21), estado real:**

| Tipo | Procedimiento hoy | Comprobado |
| --- | --- | --- |
| Clave del gate | `backup-key` → `restore-key` | Sí (T5) |
| Gate (registro) | Nunca se restaura en silencio; un registro viejo bloquea | Sí (T5, E4a) |
| `state.json` | Se detecta si discrepa del registro firmado; la recuperación es devolver la copia del proyecto (git) y verificar; no se reescribe solo | Detección sí (E4a); «devolver desde git» es manual, no automatizado |
| Diario | Eventos válidos preservados, daño avisado | Sí (T5) |
| Setup | Registro `evol-driven-setup.log.jsonl` y progreso; repetir completa lo que falta | Sí (T3) |
| Configuración | Está en git del proyecto; no hay comando de restauración propio | No: se apoya en git |
| SQLite (índice de código) | Es caché reconstruible (`.evol/`), no fuente de verdad | Cubierto por E4b, no repetido aquí |
| Engram / efectos externos | Reconciliación desde el diario (E5); **sin operaciones destructivas automáticas** sobre memoria ni datos externos | Reconciliación sí (E5); compensación manual, sin prueba con Engram real (E11) |

**Límites declarados:** `state.json` y la configuración dependen de git o de la copia de la persona: no hay comando que los reconstruya. La copia cifrada protege contra pérdida, no contra quien tenga copia y frase (D41). Sin Engram real no se probó la compensación de efectos externos.
