# E11 — Integración, documentación y empaquetado: plan por tramos

Fecha: 2026-12-20 · Rama: `fusion/e11-integracion` (sobre `fusion/e10-setup`, sin push) · Requisitos: R15, R16, R22, R24, R26, R28 (R21, R25 también en el plan de trazabilidad) · Decisiones: D18, D21, D28, D39, D44
Autorizada por la persona el 2026-12-20. Contrato: `plan fusion v2.md` §E11. Se avanza tramo a tramo con tu visto bueno; no hay push, publicación ni commit sin que lo pidas (R28: publicación bloqueada).

## Punto de partida (medido hoy, sin cambios)
- `package.json`: `evol-driven` 0.1.0, `private: true`, bin `evol-driven`, pero `engines.node` sigue en `^22.19.0 || >=23.6.0` (D7 exige ≥ 24).
- Faltan en la raíz: `DEPENDENCIES.md`, `CHANGELOG.md`, SBOM. Existen `README.md`/`README.en.md`, `THIRD_PARTY_NOTICES.md`, `TRADEMARKS.md`, `docs/readme-reference.md` y `docs/fusion/trazabilidad.md` (85 líneas).
- CI: `ci.yml`, `publish.yml` (neutralizado en E1), `skill-evals.yml`, dos de Windows. La matriz de 3 SO con Node 24 existe pero no se ha ejecutado sobre esta rama (A6 de E0 era solo para esa prueba).
- Heredados de etapas anteriores (todos pasan a E11): setup con Pi y `npm` reales, Engram real, compensación de efectos externos, Pi exacto (D44), pruebas inestables bajo carga (8, listadas en `e10-informe.md` y `e9`/`integracion-e4-e6`), bubblewrap con pty fabricada, tokens exactos con Claude (NO VERIFICADO), restos de código `gentle-ai` y el «pin» como sello, retirada de originales fusionados de skills, `rdd-defect-workflow` → `revision-nativa-defectos`, variante es de las 16 skills del shell.

## Reglas que se mantienen
- Aprobar y avanzar siguen siendo solo humanos; el tarball **no contiene rutas de bypass** (los mecanismos de confirmación inyectables existen solo en pruebas).
- Herramientas externas, Pi/npm/Engram reales y cualquier descarga: solo con tu autorización explícita para cada una; Engram aislado (nunca `~/.engram` ni el puerto 7437).
- Sin push, publicación, CI remota ni commit sin que lo pidas; publicar sigue bloqueado hasta la auditoría independiente (R28, D36).

## Tramos
| Tramo | Trabajo | Terminado cuando |
| --- | --- | --- |
| **T1 Inventario y brechas** | Tabla requisito R1–R28 → evidencia existente → brecha; lista de documentos exigidos y su estado; inventario de pendientes heredados con dueño; qué de Gentle AI queda físicamente; qué pruebas inestables y por qué. Sin código | Cada requisito con estado; decisiones planteadas para tu visto bueno |
| **T2 Estabilidad y limpieza** | Tratar las pruebas inestables bajo carga (causa, no `retry` que oculte); retirar el código muerto de `gentle-ai`, el sello de pin y los originales fusionados que D18 manda retirar; `engines.node ≥ 24`; fijar Pi exacto (D44) | Suite sin inestabilidad conocida; sin dos implementaciones de lo mismo |
| **T3 Documentación** | README es/en, referencia CLI y de herramientas, flujo evol, guías de agentes y skills, seguridad, privacidad, compatibilidad y recuperación; paridad es/en comprobada | Documentos con paridad y sin enlaces rotos; cada afirmación con su prueba o marcada NO VERIFICADO |
| **T4 Dependencias, avisos y SBOM** | `DEPENDENCIES.md`, `THIRD_PARTY_NOTICES.md` completo, `CHANGELOG.md`, SBOM y manifiesto de empaquetado reproducibles desde una revisión identificada | Inventario = lockfile = tarball; hashes registrados |
| **T5 Prueba E2E desde tarball** | Los 12 pasos del plan (HOME limpio, setup, doctor, proyecto, ciclo briefing→retro con gates, memoria, agentes, revisión con y sin binario, proyecto 0.5, interrupción, desinstalación) con Pi, `npm` y Engram **aislados reales** si los autorizas; lo que no se pueda, NO VERIFICADO | Los 12 pasos con evidencia o declarados; el tarball sin rutas de bypass |
| **T6 Matriz de 3 SO y cierre** | CI en Linux, macOS y Windows (necesita tu permiso para empujar la rama de CI); fallo cerrado de D39; matriz R1–R28 completa; informe con límites | Matriz aprobada o brechas nombradas; cierre pendiente de tu aprobación |

## Qué necesitaré de ti
- **Autorización de red y herramientas para T5:** instalar Pi y `gentle-engram` reales y levantar una Engram aislada (como en E0), y dónde (HOME temporal).
- **Push de una rama para la CI de 3 SO (T6):** es la autorización A6 de E0, que nunca se usó para esta línea de trabajo.
- Decisiones de limpieza de T2 (qué se borra físicamente de Gentle AI) se plantearán al cerrar T1.

## T1 — hecho (2026-12-20): inventario y brechas (sin código)

Método: lectura de los informes de etapa aprobados, de `docs/fusion/trazabilidad.md`, del árbol (`grep`, `ls`) y de `package.json`/`ci.yml`/`publish.yml`. **No se re-ejecutó ninguna prueba**: «cumple» significa «una etapa aprobada lo comprobó»; E11 debe re-verificarlo en la matriz final (T6).

### A. Requisitos R1–R28
| Req | Evidencia existente | Brecha para E11 |
| --- | --- | --- |
| R1 Paquete, marca y bin | `package.json` `evol-driven` 0.1.0, bin `evol-driven` (E1) | El bin apunta a `bin/gentle-shell.mjs`; archivos `*gentle-shell*`, `GENTLE_*`, `~/.gentle-shell` siguen (backlog E1); `engines.node` aún `^22.19.0 \|\| >=23.6.0` (D7: ≥ 24) |
| R2 Marca visible | Launcher y ayuda con `evol-driven` (E1) | `docs/readme-reference.md` tiene 144 menciones a `gentle-shell`/`gentle-pi`; README 3 y README.en 3; `bin/gentle-shell-install.mjs` |
| R3 Sin telemetría | `network-policy.test.ts` (estática) | Sin prueba dinámica de red; módulos de telemetría heredados siguen en el árbol |
| R4 Revisión nativa opcional | E2/E4a/E7; T31 | Paso 9 del E2E (con y sin binario) sin ejecutar |
| R5 Trazabilidad de pruebas portadas | Inventarios `pruebas-origen/destino.json`, informes E4b–E4d | Cierre de la matriz portado→prueba en T6 |
| R6 Gate humano compatible 0.5 | E4a/E7/E10; T10, T29 | T01/T02 con bubblewrap y pty reales: solo sondas (S6) |
| R7 Engram y journal | E5; diario (E10) | Engram real **caído a mitad de sesión** en E5/E7: reconciliación probada solo con puerto simulado |
| R8 Flujo y continuidad | E6/E7 | **T24** (caso crítico asignado a E6/E11) sin prueba nombrada; E2E paso 7 |
| R9 Agentes | E8; T14 | Coordinador con el lanzador real de subagentes de Pi y proveedor real |
| R10 Skills | E9; T11, T12 | Auditoría y **aprobación de las 64 skills = acto tuyo**; evals con modelo NO VERIFICADO |
| R11 i18n es/en | E3, E9; T25 | Skills del shell (16) solo en inglés; `readme-reference.md` y docs heredadas en inglés; traducciones sin revisión humana |
| R12 Setup y doctor | E10 | Setup con Pi/`npm` reales y `doctor` sin detectar `gentle-engram` |
| R13 Compatibilidad 0.5 | E10 (fixture) | Fixture reconstruido a mano salvo el gate-log; E2E paso 10 |
| R14 Presupuesto de prompt | `prompt-budget-per-language.test.ts`, D50 | Tokens exactos con tokenizador de Claude: NO VERIFICADO |
| R15 CI de 3 SO, Node 24 | `ci.yml` (Ubuntu + un trabajo de macOS) y 2 flujos de Windows | **Nunca se ejecutó sobre esta línea**; `ci.yml` no corre la suite en macOS/Windows; no hay matriz |
| R16 Docs, dependencias y avisos | README es/en, `THIRD_PARTY_NOTICES.md`, `TRADEMARKS.md` | Faltan `DEPENDENCIES.md`, `CHANGELOG.md` y las 7 guías/referencias del plan |
| R17–R18 Frontera y gate | E0-S/E4a/E7; T02–T09 | Validación con bubblewrap y pty fabricada en una máquina real |
| R19 Memoria reconciliable | E5; T15–T17 | Engram real |
| R20 Privacidad | `privacidad.md` (E0.10), retención D49; T18 | Guía de privacidad de usuario; prueba E2E de ciclo de vida de datos |
| R21 Dependencias fijadas | `dependencias.json`, `inventario-legal.json`, lockfile | **Pi sin pin exacto (D44)**: peer `>=1.2.0`, lockfile 1.8.0; sin SBOM; integridad de paquetes de setup no verificada al instalar; binarios (`gentle-ai`, Engram) sin verificación E2E |
| R22 Recuperación | E10 (clave, diario, setup) | `state.json`/configuración sin comando; compensación de efectos externos |
| R23 Inyección de instrucciones | Evals deterministas (E9), T13 | Corrida con modelo NO VERIFICADO |
| R24 Matriz completa | `trazabilidad.md` (generada en E0, «evidencia de ejecución no existe todavía») | **Regenerarla con evidencia real**: R25 sin decisión, 10 requisitos sin caso crítico |
| R25 Presupuestos | E6/E8 | **T27** sin prueba nombrada; sin decisión asociada |
| R26 Tarball reproducible | `verify-package-files.mjs` (522 archivos), `test:packed-package` | **Sin E2E desde tarball**; `prepack` ejecuta `pnpm test` y `pnpm install` en `web/tower` (red): `npm pack`, incluso `--dry-run`, los dispara; T26 sin prueba |
| R27 Cero hallazgos críticos/altos | `riesgos.md`, informes por etapa | Sin barrido final consolidado de seguridad |
| R28 Publicación bloqueada + auditoría | `private: true`; `publish.yml` exige el repo upstream (T28) | **Auditoría final independiente (D36) = acto de terceros/tuyo**, no automatizable |

### B. Documentos exigidos por el plan
| Documento | Estado |
| --- | --- |
| README es/en | Existe, corto (refiere a `readme-reference.md`) |
| Referencia CLI y de herramientas | Parcial: `readme-reference.md` heredado en inglés y centrado en `gentle-shell`; sin referencia de `evol-driven approve/next/doctor/setup/restore-key/agents/skills…` ni de las herramientas `evol_*` |
| Flujo evol, agentes y skills | Dispersos en informes de etapa (`e6`, `e8`, `e9`), no como guía de usuario |
| Guías de seguridad, privacidad, compatibilidad y recuperación | No existen como guías; el contenido está en `privacidad.md`, `riesgos.md`, `e10-plan.md` |
| `DEPENDENCIES.md`, `CHANGELOG.md`, SBOM, manifiesto de empaquetado | **No existen** |
| `THIRD_PARTY_NOTICES.md` | Existe; cubre E1, E9 y E10; revisar contra el lockfile |

### C. Restos de Gentle AI (medido)
839 apariciones de `gentle-ai` en 131 archivos de `bin lib extensions scripts runtime assets skills .github`. Se reparten así:
- **Se queda por D18 (revisión nativa opcional):** `lib/review-integration-v2.ts` (123), `lib/native-review-cli.ts` (79), `lib/review-host-relay.ts`, `lib/gentle-ai-binary.ts`.
- **Es el arnés heredado, solo con nombre viejo (renombrado gradual):** `extensions/gentle-ai.ts` (88), `lib/agent-assets.ts`, `lib/gentle-shell-launcher.ts` (34).
- **Candidato a retirar (D18):** `scripts/gentle-ai-installer.mjs` (23), `scripts/maintainer/provider-relay-matrix.mjs` (22), `lib/gentle-shell-uninstall.ts` (18), los restos de `bin/gentle-shell.mjs` (22: pin como sello, `setup --check`), `desktop`/`tower`/`home import-pi`/`upgrade`/`self-uninstall`/instalador web (aprobados para retirar en T1 de E10).
- Originales de skills fusionadas (`skill-creator`, `skill-improver`, `gentle-ui-design`) y `rdd-defect-workflow`→`revision-nativa-defectos`: pendientes de E9.

### D. Inestabilidad bajo carga (8 pruebas, sin causa investigada)
`design-canvas-parts` («Implement only this stays disabled…»), `asset-installation-runtime` (SDK descubre activos), `gentle-agents` (2: admisión del ejecutor acotado; herramienta de clon ajeno), `delivery-conflict-markers` (P9 guard), `gentle-ai-installer` (3: publicación en Windows simulada) y `gentle-shell-bundled` («concurrent starts…», visto una vez). Todas pasan aisladas; fallan con tiempos de 15–24 s en la suite completa con concurrencia 2. T2 debe hallar la causa (carga, temporizadores, procesos hijos) en lugar de añadir reintentos.

### E. Hallazgo operativo
`npm pack` (y `--dry-run`) ejecuta `prepack`: suite completa + `pnpm run build:tower`, que hace `pnpm install` dentro de `web/tower` (descarga de red). Lo detuve a tiempo; el árbol quedó intacto. Para el E2E del tarball hay que empaquetar con `--ignore-scripts` tras ejecutar esas comprobaciones por separado, o decidir si `web/tower` entra en 0.1.0 (rediseño de Tower pendiente por tu parte).

### F. Decisiones que necesito de ti antes de T2
1. **Retirada física de Gentle AI (D18):** ¿retiro ahora el instalador (`scripts/gentle-ai-installer.mjs`), `provider-relay-matrix`, `uninstall`/`desktop`/`tower`-launcher y los comandos ya aprobados en E10 (`home import-pi`, `upgrade`, `self-uninstall`, instalador web), conservando solo lo de la revisión nativa? Propuesta: **sí**, con sus pruebas.
2. **Rebrand pendiente:** ¿renombro ahora `bin/gentle-shell.mjs` → `bin/evol-driven.mjs` y reescribo `readme-reference.md` bajo la marca Evol, o lo dejo como backlog posterior a 0.1.0? Propuesta: bin y textos visibles **sí**; variables `GENTLE_*` y archivos internos **no** (siguen gradual).
3. **Pi fijado (D44):** propongo fijar **1.8.0** (la versión con que corre toda la suite y el lockfile) como `devDependency` exacta y declarar el rango soportado; ¿lo confirmas o prefieres otra?
4. **`web/tower` en 0.1.0:** ¿entra en el tarball (necesita `pnpm install` con red al empaquetar) o se excluye hasta que integres tu rediseño?
5. **`engines.node ≥ 24`:** lo aplico en T2 (D7); avísame si prefieres mantener el rango amplio para 0.1.0.

### Decisiones de la persona al cerrar T1 (2026-12-20)
- **Tower (decisión final, 2026-12-20):** el `web/tower` heredado **no puede ir en 0.1.0** (marca Gentle en 5 archivos de `src`, p. ej. «GENTLEMAN CLUB»). La persona eligió la **opción C: integrar Nexus** (`evol-tower-rediseno/design/nexus-g3-r1/g4/`); B (`tower-redisenado/dist`) queda descartada. La integración es una etapa propia, **ET**, descrita en `et-plan.md`, que debe cerrar antes de T4–T6 de E11 (el tarball y el E2E la llevan). Mientras ET no esté autorizada, T2 **no toca** Tower (`lib/tower-server.ts`, `web/tower`, lanzador de Tower, `gentle-tower`).
- **Aprobadas:** (2) retirada física de Gentle AI, conservando solo la revisión nativa y **excluyendo todo lo de Tower**; (3) rebrand: `bin/gentle-shell.mjs` → `bin/evol-driven.mjs` y reescritura de `readme-reference.md` bajo la marca Evol, con `GENTLE_*` y archivos internos graduales; (4) Pi **1.8.0** exacto; (5) `engines.node ≥ 24`.

## T2 — en curso (2026-12-20): estabilidad y limpieza

**Hecho:** Pi fijado a `1.8.0` exacto en `devDependencies` y en `pnpm-lock.yaml` (D44; `--frozen-lockfile` valida); el peer queda en `>=1.2.0` porque `installer-preflight` exige ese formato como mínimo soportado. `doctor` da `aviso` (no fallo) si el Pi encontrado no es 1.8.0 (`PI_PINNED`, clave `doctor.pi_unverified`).

**Hallazgo — `engines.node ≥ 24` no es un cambio de una línea:** el instalador heredado (`installer-preflight/probes/runner/server/downloads`, `install-wizard`, `bootstrap.*`, `gentle-ai-installer`; ~6.000 líneas y 14 archivos de prueba) codifica el rango antiguo `^22.19.0 || >=23.6.0`; al subirlo fallan 10 pruebas que prueban justo 22.19 y 23.6. Lo revertí. Subirlo bien va **junto con la retirada de ese instalador** (decisión 2), que es el siguiente paso de T2 y es grande: afecta a `verify-package-files` (68 artefactos fijados), `bundled-install` (se conserva: gestiona el Engram empaquetado) y la ruta de instalación de 0.1.0 (`npm i -g evol-driven`).

**Pendiente de T2:** retirada del instalador y de lo aprobado, rebrand del bin y de `readme-reference.md`, causa de las pruebas inestables (la máquina estaba con carga 6–7 por otras sesiones mientras corrían) y `engines.node`.

## T2 — tramo del instalador, bin y Node (2026-12-20, tras cerrar ET)
- **Retirado (instalador web y empaquetado de instaladores):** `bin/gentle-shell-install.mjs`, `scripts/{installer-server,install-wizard-preview,bootstrap.sh,bootstrap.cmd,test-installer-acceptance.sh,verify-installer-tap,build-installer-bundles}`, `assets/install-wizard/`, `docs/install-wizard.md`; en `installer-downloads.mjs` y `installer-windows.mjs`, `launchWizard`, `bootstrap`, `windowsBootstrapMessage` y `bootstrapWindows` (código muerto sin el asistente); job `installers` de `publish.yml`; pasos del instalador en `ci.yml`; pruebas `install-wizard`, `installer-server`, `installer-bundles`, `installer-posix-bootstrap`, `installer-windows-bootstrap`, `verify-installer-tap` y la prueba del job `installers`.
- **Conservado a propósito (lo usa código que se queda):** `installer-downloads`, `installer-preflight`, `installer-probes`, `installer-runner`, `installer-windows`, `bundled-install`, `bundled-wizard`, `gentle-ai-installer`/`install-gentle-ai` (descarga del binario de la revisión nativa) y `main-channel`/`build-distribution` (aún los referencian `verify-package-files` y pruebas). Su retirada exige separar antes el canal de actualización por npm; queda como decisión aparte.
- **Bin:** `bin/gentle-shell.mjs` → `bin/evol-driven.mjs` (referencias en código, pruebas, docs y `package.json`; runtime regenerado; `evol-driven --version` responde `evol-driven 0.1.0` y Pi 1.8.0).
- **`engines.node`:** `>=24.0.0` (D7), con README es/en y `readme-reference.md` actualizados. Las pruebas de preflight y probes que fijaban 22.19 / 23.6 como «soportado» pasan a 24.0 como suelo.
- **Pruebas de política Pi:** tres pruebas heredadas ajustadas al pin exacto `1.8.0` (D44).
- **Suite completa tras el tramo:** 12.315 pruebas, 12.247 pasan, 2 fallos reales, ambos corregidos: (1) el guardián de actos humanos (`lib/evol/guard.ts`) no reconocía `evol-driven.mjs approve` tras el renombrado del bin (regex sin `.mjs` para `evol-driven`; es un control de seguridad, ahora cubierto por la prueba existente); (2) `design/system.md` citaba `assets/install-wizard/wizard.css` como fuente de sus tokens; los tokens de marca se conservan como referencia en `design/evol-brand-tokens.css` (no se distribuyen como UI). Prueba de ambos en verde aislada; la suite completa no se repitió tras el arreglo.

## T4 — dependencias, avisos y SBOM (2026-12-20)
- **Entregado:** `scripts/generate-sbom.mjs` (CycloneDX 1.5 determinista, solo desde `package.json` + `pnpm-lock.yaml`, sin marcas de tiempo ni red; `--check`), `docs/fusion/evidencias/sbom.cdx.json` (95 componentes con SHA-512 del lockfile), `DEPENDENCIES.md`, `CHANGELOG.md` (0.1.0 sin publicar) y un bloque nuevo en `THIRD_PARTY_NOTICES.md` para los binarios por plataforma de `@ff-labs/fff-bin-*` y `@yuuang/ffi-rs-*`.
- **Alcance del SBOM:** cierre de producción del paquete. Los paquetes `@earendil-works/*` (los aporta Pi) se registran sin descender a su árbol (AWS SDK, Anthropic SDK…): ese árbol es de Pi, no se distribuye aquí.
- **Prueba:** `tests/evol-dependencies.test.ts` (6 casos): SBOM igual al derivado del lockfile, hash por componente, `DEPENDENCIES.md` nombra cada dependencia declarada y el suelo de Node, cada componente tiene aviso, `zod` y el SDK MCP siguen fuera, el changelog encabeza con la versión.
- **Límites:** 24 componentes llevan licencia `NOASSERTION` en el SBOM (paquetes de plataforma no instalados aquí y paquetes con varias versiones instaladas); sus licencias están en los avisos. «Tarball = SBOM» y los hashes del tarball se comprueban en T5 (`npm pack --ignore-scripts`); hoy solo se verifica inventario = lockfile.

## T3 — documentación de producto (2026-12-20)
- **Entregado:** `README.md` / `README.en.md` actualizados (flujo fusionado, uso, enlaces); `docs/evol/flujo{,.en}.md` (escalas, fases, documento de trabajo, veredictos, relación con ODD, memoria); `docs/evol/referencia{,.en}.md` (comandos de terminal, `/evol-*`, 15 herramientas de solo lectura, archivos del proyecto); `docs/evol/seguridad{,.en}.md` (modelo de amenazas, modo protegido por SO, gate, privacidad, compatibilidad 0.5, recuperación).
- **Prueba:** `tests/evol-docs.test.ts` (4 casos): paridad es/en de encabezados y filas de tabla, enlaces relativos que resuelven, y que la referencia nombra cada herramienta (`EVOL_TOOLS`) y cada comando de sesión (`SESSION_COMMANDS`) en ambos idiomas, sin herramientas que aprueben.
- **Cada afirmación** sale del código, de `evol-driven evol --help` o de los informes E0-S/E10; lo no comprobado queda marcado NO VERIFICADO (rotación de logs D49, WSL/contenedores, sandbox con proveedor real).
- **Fuera de T3 / pendiente:** guías detalladas de agentes y skills (viven en los informes E8/E9 y en las skills), traducción de `readme-reference.md` (heredado, en inglés; R11), revisión humana de las traducciones.

## T5 — prueba E2E desde tarball (2026-12-20)
Autorizada por la persona (Pi, `npm`, `gentle-engram` reales; Engram aislada). Entorno: `/mnt/evol-lab/evol-driven-e0/t5/` (HOME y prefijo propios, Node 24.20.0), Engram 3.7.2 aislada en `127.0.0.1:7457` con datos propios (`~/.engram` y el puerto 7437 no se tocaron; el servidor se detuvo al terminar). Tarball: `npm pack --ignore-scripts` → `evol-driven-0.1.0.tgz`, 17.517.378 B, 2.475 archivos, integridad `sha512-YLAmIZhecXQn1Tlsg1KnFKOUrxwxa/29R29miQp/59OfM8SLEwapMRZHS0dHV2LPJapyywtsf8KCTYM2rupTzA==` (antes de añadir `DEPENDENCIES.md` y `CHANGELOG.md` a `files`; hay que reempaquetar). Evidencia en `docs/fusion/evidencias/t5/`.

| Paso | Resultado | Cómo |
| --- | --- | --- |
| 1 Instalación en HOME limpio | **Cumple** | `npm install -g --prefix` del tarball: 191 paquetes, `evol-driven --version` → `evol-driven 0.1.0` |
| 2 Setup | **Cumple** | sin sí → exit 3 con el plan; con `EVOL_DRIVEN_ACCEPT_DOWNLOADS=1` instala `gentle-engram@0.8.0` real; segunda corrida «nada que hacer»; `--check` sin pendientes |
| 3 Doctor | **Cumple** (con avisos honestos) | detecta Node, modo protegido (bwrap), Engram aislada, Git, proyecto, 35 agentes; avisa Pi 1.10.0 ≠ 1.8.0 y revisión nativa desactivada |
| 4 Creación de proyecto | **Brecha F2** | el producto no tiene `new`/`init`; el proyecto se creó con `initState` y `ensureEngramProject` del tarball |
| 5–6 Ciclo y gates | **Parcial, a propósito** | briefing: `closeout` sin artefacto → BLOCK; con `.feature` → PASS y `LISTO_PARA_APROBACION`. `approve` y `next` sin terminal → exit 3. **No ejecuté `approve`/`next`** (acto humano, CLAUDE.md §3); la cadena de gates firmada se cubre con las pruebas del tarball (`evol-flow-e2e` 9/9, `evol-compat-v050` 6/6, `evol-authorization` 6/6) |
| 7 Memoria y continuidad | **Cumple** | sesión Pi real (sin modelo) con `gentle-engram` real: 2 eventos → `mem_save` `saved` (acuse por `tool_execution_end`), segunda sincronización sin reenvío, confirmar real y desconocido, estado 2 confirmados; `evol-driven memoria` coherente |
| 8 Agentes | **Cumple** | `agents list` (35); `agents disable` sin terminal → exit 3 |
| 9 Revisión con y sin binario | **Sin binario: cumple; con binario: NO EJECUTADO** | doctor «Revisión nativa desactivada»; descargar el binario `gentle-ai` no estaba autorizado |
| 10 Proyecto evol 0.5 | **Cumple** | `evol-compat-v050` 6/6 con el contenido del tarball extraído |
| 11 Interrupción | **Cumple con salvedad F4** | `kill -9` en medio de `setup`: queda `settings.json.lock`; el reintento inmediato falla con «código de salida 0»; pasados ~12 s (caducidad del bloqueo de Pi) el reintento completa y el registro lo anota. `evol-recovery` 6/6, `evol-setup` 9/9 |
| 12 Desinstalación | **Parcial (F5)** | `self-uninstall --dry-run` lista lo que borra y lo que no toca; no se ejecutó el borrado real. Reversión de la prueba: borrar `t5/` |

Hallazgos (ninguno corregido salvo F7; decisiones tuyas):
- **F1 Pi no fijado en el tarball.** El peer es `>=1.2.0`: `npm` resolvió Pi **1.10.0**, no 1.8.0 (D44). `doctor` lo avisa, pero la instalación no lo impide. Propuesta: peer exacto `1.8.0` (o rango acotado) y la misma exactitud en `setup`.
- **F2 Sin comando para crear proyectos.** Falta el equivalente de `evol new`/`evol init`; sin él nadie crea `evol.config.json`, `state.json` ni `.engram/config.json` (D51 dice que `init`/`setup` lo escribe, y `ensureEngramProject` no se llama desde ningún comando). `doctor` en un proyecto recién creado a mano marca `XX` por `.engram/config.json` y por la clave del gate.
- **F3 La clave del gate** solo existe tras la primera aprobación; el mensaje de `doctor` («restáurala desde una copia») confunde en un proyecto nuevo.
- **F4 Reintento tras interrupción** de `setup`: mensaje «código de salida 0» engañoso durante el bloqueo de Pi (~10 s).
- **F5 Textos heredados:** `self-uninstall` sigue hablando de «Gentle Shell», `gentle-ai` y rutas `~/.gentle-shell` (renombrado gradual, D6).
- **F6 El tarball incluye `tests/` (15 MB) y `docs/` (13 MB).** Nada en `lib/`/`bin/` ofrece un bypass del gate (no hay `--yes` ni variable de entorno; `ask` solo se inyecta por parámetro de librería), pero el plan pide «sin rutas de bypass» y conviene decidir si `tests/` se publica.
- **F7 (corregido).** `DEPENDENCIES.md` y `CHANGELOG.md` no estaban en `files`; ahora sí (`tests/evol-dependencies.test.ts`, 7/7).
- **No verificado aquí:** modelo real (todo con proveedor de fixture), sandbox con proveedor real, `approve`/`next` interactivos, revisión con binario, macOS y Windows (T6).

### T5 — F1 y F2 resueltos (2026-12-20, a petición de la persona)
- **F1 (Pi fijado).** `package.json`: los peers de `@earendil-works/pi-coding-agent`, `pi-ai` y `pi-tui` pasan de `>=1.2.0`/`*` a **`1.8.0` exacto** (D44). Comprobado con un tarball real: `npm install -g` instala Pi 1.8.0 (antes 1.10.0) y `doctor` dice «ok Pi 1.8.0». El suelo de ejecución del lanzador sigue siendo `MIN_PI_VERSION` 1.2.0 y el del instalador `PI_RUNTIME_FLOOR` 1.2.0: el peer exacto lo aplica `npm`, no el lanzador. `checkPeerVersionPin` acepta ahora un peer exacto igual o superior al mínimo; `scripts/installer-preflight.mjs` ya no deriva su suelo del peer. Pruebas actualizadas (`package-manifest`, `gentle-shell-launcher`, `installer-preflight`) y una nueva para el peer exacto. Coste: quien ya tenga otro Pi (p. ej. 1.10.0) recibirá un conflicto de peers de `npm`; actualizar Pi sigue siendo un cambio controlado (D44).
- **F2 (crear proyectos) y F3.** Nuevo `evol-driven init [carpeta]` (`lib/evol/init.ts`, `runtime/evol/init.mjs`, i18n es/en): valida todo antes de escribir y crea `evol.config.json`, `.evol/state.json` en `briefing`, la clave del gate en la carpeta del controlador (nunca en el proyecto), `.engram/config.json` con `evol-<projectId>` (D51), una línea del journal y las líneas de `.gitignore`. No aprueba ni avanza y no ofrece unirse a una fase posterior (eso marcaría fases como hechas sin aprobación). Opciones: `--name`, `--perfil`, `--disciplinas`, `--modulo nombre=ruta[:ID,ID]`, `--lenguaje`, `--no-memory`. Con la clave creada en `init`, el aviso de `doctor` sobre clave ausente deja de aparecer en proyectos nuevos (F3).
- **Defecto hallado de paso.** El ejecutable solo enrutaba una lista fija de subcomandos: `evol-driven restore-key` no figuraba y abría el agente en vez de restaurar la clave. Corregido (`restore-key` e `init` en `EVOL_SUBCOMMANDS`) y una prueba compara esa lista con `HUMAN_COMMANDS`/`READ_COMMANDS` para que no vuelva a divergir.
- **Pruebas:** `tests/evol-init.test.ts` (6 casos). Reempaquetado: 17.527.304 B, 2.484 archivos, `sha512-Bjz7tgojuCcnyLEhAfdkUgZUYA+cUd/aW+PJFzD3FHdaN277GZmVHpddGJhyEfohNRHG+igJ8iqdC26QDgCZKQ==` (incluye `DEPENDENCIES.md`, `CHANGELOG.md` y `init`); instalación limpia → `init` → `doctor` sin `XX` → `approve` sin terminal exit 3.
- **Límites:** `init` no instala agentes ni escribe `.prettierignore` (el origen sí); `agents install` sigue siendo un paso aparte. NO VERIFICADO: `init` dentro del sandbox protegido (el controlador está fuera de él).

## T6 (parcial): matriz de 3 SO — 2026-12-20

Autorizada la rama de CI `ci/t6-matriz` (A6) en `origin`. Flujo: `.github/workflows/evol-matriz.yml` (Node 24, pnpm 11.1.1, solo ramas `ci/**` o a mano): `typecheck`, `check:runtime-modules`, `generate-sbom --check` y las 63 suites `tests/evol-*.test.ts`; logs 90 días (D49). Ejecución de referencia: run 50637265170, verde en los tres.

| SO | Pruebas | Pasan | Fallan | Omitidas |
| --- | --- | --- | --- | --- |
| Ubuntu | 666 | 660 | 0 | 6 |
| macOS | 666 | 659 | 0 | 7 |
| Windows | 666 | 648 | 0 | 18 |

Defectos del producto hallados y corregidos por la matriz: `fsync` con descriptor de solo lectura en Windows (EPERM, controlador del gate); nombres de artefactos firmados con `\` en Windows (ahora siempre `/`); comparación de rutas de skills sin resolver enlaces (macOS `/var`); `ruleId` y rutas de hallazgos con `\`; `doctor` avisaba «modo abierto» de la clave en Windows (no hay bits POSIX: ahora «desconocido»); herramientas externas en Windows (se buscan con `.exe`; los scripts `.js/.mjs/.cjs/.sh` se lanzan por su intérprete, sin shell); comprobación del script principal de `build-evol-agents`. Defectos de proceso: SBOM dependiente de la plataforma (la comprobación tolera la licencia que un SO no puede leer); módulos de `runtime/` deben generarse con Node 24; había versionado por error el enlace `node_modules`.

**Omitidas en Windows (no verificado allí):** las 3 pruebas de terminal real (`approve`/`next` con pty fabricada con herramientas de Linux; en D39 los ciclos protegidos no existen en Windows), bwrap, VectorCraft, informe DOCX/PDF, las herramientas reales (trivy, checkov, syft, schemathesis, zaproxy, testssl, gitleaks), 3 pruebas de enlaces simbólicos (el rechazo de enlaces en lectura de documentos y del QA_REPORT), nombres de archivo con caracteres de control (inválidos en Windows) y el borrado de enlaces de skills revocadas. Los enlaces simbólicos son una propiedad de seguridad: queda **sin verificar en Windows** hasta una prueba propia con enlaces reales.

Pendiente de T6: alinear el `ci.yml` heredado (aún referencia suites del instalador retirado y el binario `gentle-ai`), la matriz R1–R28 y el informe de cierre. El cierre de E11 es tuyo.

### T6 (cierre del tramo, 2026-12-20)
`ci.yml` alineado y verde (run 50639157585) y matriz R1–R28 en `e11-matriz-r.md`. Cambios: ramas `ci/**` y `workflow_dispatch`; ya no exige `GENTLE_PI_REQUIRE_NATIVE_BINARY`; `scripts/test-packed-runner.mjs` lee el nombre del paquete y omite la parte del binario local cuando no hay postinstall (D18). **E11 queda a falta de tu aprobación de cierre**; quedan abiertos F4, F5, F6 y lo marcado «no verificado» en la matriz.
