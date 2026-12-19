# E7 — Extensión y CLI: plan por tramos (propuesta)

Fecha: 2026-12-19. **Propuesta de diseño; no autoriza ni inicia E7.** E7 necesita la autorización de inicio de la persona y, antes, la integración
(`integracion-e4-e6.md`) verificada. Contrato: `plan fusion v2.md` §E7 (esfuerzo L; requisitos R6, R12, R17, R18) y D2, D7, D12, D22–D25, D40, D55.
Base propuesta: `fusion/integracion-e4-e6`; rama de trabajo `fusion/e7-extension`.

## 1. Punto de partida (lo que ya existe en la integración)
| Pieza | Estado | Dónde |
| --- | --- | --- |
| Núcleo `lib/evol/` (pipeline, gate, controlador, disciplinas, verificación, journal, interrogación, flujo de trabajo, cierre) | Hecho | `lib/evol/*` |
| Herramientas de solo lectura de código y conocimiento | Definidas como tabla `READ_ONLY_TOOLS` (7: `evol_find_symbol`, `evol_impact`, `evol_trace`, `evol_coverage`, `evol_risk`, `evol_knowledge_search`, `evol_knowledge_status`), **sin registrar** en Pi | `lib/evol/code-tools.ts` |
| Herramientas de memoria | Módulo definido, **sin registrar** | `lib/evol/memory/tools.ts` |
| CLI (`approve`, `next`, `interrogate`, `disciplines`, `backup-key`, `status`, `doctor`, `memoria`, `skills`, `mejora`, `sprint`) | Despacho hecho; falta la superficie final (D12) y `setup` | `lib/evol/cli.ts`, `bin/gentle-shell.mjs` |
| Extensión Pi de evol | **No existe** (`extensions/` solo tiene lo heredado) | — |
| Registro en Pi | El paquete ya carga `./extensions`; basta añadir `extensions/evol.ts` | `package.json` (`pi.extensions`) |

Faltan por tanto: la extensión, los contratos por herramienta (entrada, salida, efectos, permisos, errores, timeout), los comandos de sesión, los hooks y el CLI final.

## 2. Tramos
| Tramo | Contenido | Entregable verificable | Depende de |
| --- | --- | --- | --- |
| **T1 Contratos** | Un contrato por herramienta con los seis campos del plan (entrada, salida, efectos, permisos, errores, timeout) sobre `ReadOnlyTool`; catálogo de las 11 herramientas del plan (`evol_status`, `evol_prerequisites`, `evol_verify`, `evol_disciplines`, `evol_impact`, `evol_trace`, `evol_lessons`, `evol_knowledge_search`, `evol_interrogate`, `evol_checkpoint`, `evol_handoff`) + memoria. Las que ya existen se completan; las que faltan se escriben. `evol_checkpoint` y `evol_handoff` se reinterpretan sobre el documento de trabajo y `continuity.ts` de E6 (D10: sin `checkpoint.md` heredado) | Prueba de forma: toda herramienta declara `mutates: false` salvo las que escriben el documento de trabajo, y esas no tocan gate-log, `state.json` ni la clave | Integración verificada |
| **T2 Extensión mínima** | `extensions/evol.ts`: registra las herramientas con typebox, activa solo si hay `evol.config.json`, traduce descripciones por catálogo (D5), aplica el timeout del contrato y devuelve errores traducidos | Prueba con el `ExtensionAPI` de pruebas del shell: herramientas registradas, ausentes fuera de un proyecto evol | T1 |
| **T3 Comandos de sesión** | `/evol`, `/evol-status`, `/evol-fase`, `/evol-impacto`, `/evol-memoria` (solo lectura; usan los mismos módulos que el CLI) | Prueba por comando: salida, idioma, sin escritura | T2 |
| **T4 Hooks** | `session_start`: presenta estado, trabajo activo y memoria pendiente **sin conceder permisos**. `tool_call`: complementa los controles externos del gate (rechaza rutas sensibles y escrituras sobre `.evol/` del gate); no es frontera de seguridad (D22): la frontera sigue siendo el controlador y el sandbox | Pruebas de rutas sensibles; prueba de que ningún hook cambia permisos | T2 |
| **T5 Alias de fase** | Cablea `lib/evol-odd-phase-alias.ts` a `gentle_odd_phase` (D55): la fase evol entra solo por el alias, la inferencia heredada no se toca | Pruebas existentes de `exploration-budget`, Tower y feed intactas | T2 |
| **T6 CLI final** | Superficie D12: `approve` y `next` en la raíz; `status`, `doctor`, `memoria`, `skills`, `mejora`, `sprint`, `setup`, `interrogate`, `disciplines`, `backup-key` bajo `evol` (con alias directos temporales y aviso, si la persona los quiere). `setup` y `doctor` unificados con el instalador (D16; el binario `gentle-ai` queda a E10) | Prueba de despacho completa; salida de ayuda en es/en | T1 |
| **T7 Autorización y TTY** | Comprobar que no hay ruta alternativa para aprobar/avanzar: el agente nunca ejecuta `approve`/`next` (herramientas sin ese efecto, `tool_call` que los bloquea en bash, permisos `deny`), el CLI exige TTY real y escribe el nombre de la fase | **Pruebas reales de TTY** (pty), de procesos hijos y de concurrencia y recuperación (criterios «Terminado» del plan) | T4, T6 |
| **T8 Cierre** | Presupuesto de prompt (R14), `check:runtime-modules`, `verify-package-files`, documentación, informe de etapa y matriz de trazabilidad | Informe E7 con evidencia por criterio | T1–T7 |

Orden sugerido: T1 → T2 → (T3, T4, T5 en paralelo, no tocan los mismos archivos) → T6 → T7 → T8. Los tramos pueden ir en lotes con tu «sí» por tramo, como en E6.

## 3. Decisiones que necesito de la persona antes de empezar
1. **Aprobaciones de cierre** de E4b, E4c, E4d, E5 y E6, o autorización de empezar E7 sobre la integración sin cierre previo.
2. **D12:** ¿se mantienen alias directos (`evol-driven status`) por compatibilidad o solo existen bajo `evol`?
3. **Escritura desde herramientas:** `evol_checkpoint` y `evol_handoff` escriben el documento de trabajo. ¿Se permiten como herramientas del agente (única escritura permitida, nunca el gate) o solo por comando de la persona?
4. **Rama:** `fusion/e7-extension` sobre `fusion/integracion-e4-e6`.

## 4. Riesgos propios de E7
- **Superficie de ataque:** cada herramienta nueva es una vía hacia el agente; el contrato de efectos y la prueba `mutates: false` son el control.
- **Hook `tool_call` no es frontera** (D22): no debe presentarse como protección; el sandbox y el controlador lo son. Se documenta.
- **Pi fijado (D44):** el registro de herramientas, comandos y hooks se prueba contra la versión exacta; cada cambio de Pi repite estas pruebas.
- **E5 sin probar con `gentle-engram` real** caído a mitad de sesión: E7 cablea esa ruta; se prueba en T7/E11.
- **D55:** el alias de fase se revisa aquí; si afecta a `exploration-budget`, Tower o el feed de escritorio, se corrige en T5 antes de seguir.
- **Carga de pruebas:** las pruebas reales de TTY y de procesos hijos son sensibles a la carga de la máquina (ya vimos `ETIMEDOUT`); se ejecutan aisladas.

## 5. Fuera de E7
Agentes configurables (E8), skills es/en y registro único (E9), instalador, `setup` completo y compatibilidad 0.5 (E10), E2E en tres SO y paquete reproducible (E11).
