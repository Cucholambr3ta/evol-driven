# E7 — Extensión y CLI: informe (cerrada)

Rama: `fusion/e7-extension`, sobre `fusion/integracion-e4-e6`. Plan: `e7-plan.md`. Fecha de los tramos 1–2: 2026-12-19.
APROBACIÓN HUMANA: CONCEDIDA el 2026-12-19.

## Decisiones aplicadas por defecto (la persona no las contestó; se pueden revertir)
1. Todas las herramientas del agente son **de solo lectura**. `evol_checkpoint` y `evol_handoff` muestran lo que se registraría y lo que lee una sesión nueva; no escriben el Log. Escribir el checkpoint será un comando de la persona (`/evol-checkpoint`, T3).
2. Alias directos de D12: no se tocan en T1–T2; se deciden en T6.
3. Los proveedores de código de E4b siguen siendo opcionales en `loadContext`; **la extensión los pasa explícitamente** (`codeIntelPipelineProviders`).

## T1 — Contratos (hecho)
`lib/evol/agent-tools.ts`: 15 herramientas (`evol_status`, `evol_prerequisites`, `evol_verify`, `evol_disciplines`, `evol_lessons`, `evol_interrogate`, `evol_checkpoint`, `evol_handoff` + las 7 de E4b: símbolo, impacto, traza, cobertura, riesgo, búsqueda y estado del conocimiento), cada una con permisos (`lectura`), efectos (`lee`), errores y timeout.
`runEvolTool` valida la entrada con su esquema, aplica el timeout y falla con `UserError` traducido (`tool.unknown`, `tool.invalid_input`, `tool.timeout`).
Pruebas (`tests/evol-agent-tools.test.ts`, 6): contrato completo en todas; ejecutar todas deja gate-log, `state.json` y clave intactos; ninguna se llama aprobar/avanzar/firmar; handoff y checkpoint no escriben; entrada inválida, herramienta desconocida y timeout.

## T2 — Extensión mínima (hecho)
`extensions/evol.ts`: registra las 15 herramientas y las 3 de memoria (`evol_memoria_*`, E5) con descripciones traducidas (idioma del sistema al registrar). Cada ejecución busca el proyecto desde `ctx.cwd` (`evol.config.json` hacia arriba), carga el contexto con los proveedores de código, fija el idioma del proyecto (`locale` o sistema) y delega en `runEvolTool`. Los errores que no son de usuario se devuelven como mensaje fijo (`tool.failed`), sin pila.
`session_start`: **enciende** las herramientas dentro de un proyecto evol y las **apaga** fuera, sin tocar las demás (así no se pagan sus declaraciones en el prompt de sesiones sin evol, R14).
Ni la extensión ni sus herramientas aprueban, avanzan ni firman; los comandos de sesión llegan en T3.
Pruebas (`tests/evol-extension.test.ts`, 5): registro y descripciones traducidas; nada de aprobar/avanzar/firmar entre herramientas y comandos; respuesta dentro de un proyecto y rechazo fuera; proveedores de código cableados; encendido y apagado en `session_start` (incluida una subcarpeta del proyecto).
Empaquetado: `extensions/evol.ts` y `runtime/evol/agent-tools.mjs` registrados en `verify-package-files`; `agent-tools` en la lista de módulos de runtime (155 generados, `--check` coincide).

## T3 — Comandos de sesión (hecho)
`lib/evol/session-commands.ts` + registro en `extensions/evol.ts`: `/evol` (ayuda), `/evol-status`, `/evol-fase` (estado + lo que falta de la fase anterior), `/evol-impacto <nombre>`, `/evol-memoria`, `/evol-checkpoint [nota]` y `/evol-handoff [nota]`.
`/evol-status` y `/evol-memoria` ejecutan los mismos comandos del CLI con la salida capturada: una sola implementación (integrar, no duplicar). Checkpoint y handoff añaden una entrada al Log del trabajo activo (`recordCheckpoint`); los escribe la persona, no el agente. Ningún comando aprueba, avanza ni firma.

## T4 — Hooks (hecho)
- `session_start`: además de encender/apagar las herramientas, muestra el estado, el trabajo activo, la memoria pendiente de enviar y los archivos sin commit. **Informa y no concede nada.**
- `tool_call` (`lib/evol/guard.ts`): rechaza con motivo (a) un comando de shell que ejecute `approve` o `next` de evol-driven o de sus nombres heredados y (b) escribir, editar o redirigir sobre `gate-log.jsonl`, `state.json`, `plan-interrogado.json`, `journal.jsonl` y `evol.config.json` (D43). Solo actúa dentro de un proyecto evol.
- **Límite declarado (D22):** el guardián es un complemento. Corre en el mismo proceso que el agente y un comando de shell se puede escribir de más formas de las que un patrón puede listar; la frontera real es el sandbox del SO y el controlador. Por eso rechaza con un mensaje que dice qué hacer, y la prueba de T7 (sandbox, TTY real) es la que valida la autorización.
Pruebas (`tests/evol-session.test.ts`, 6): guardián (7 grafías de approve/next bloqueadas y 6 comandos legítimos libres; archivos protegidos por herramienta, ruta relativa y redirección; lectura permitida), comandos (ayuda, estado, fase, memoria, errores), checkpoint/handoff (Log sí, `state.json` intacto), resumen de sesión, y la extensión (comandos registrados sin ninguno de aprobar/avanzar, bloqueo con motivo, nada fuera de un proyecto).
Empaquetado: `guard` y `session-commands` en las listas de runtime y de `verify-package-files` (157 módulos, `--check` coincide).

## T5 — Rótulo de fase (D55) (hecho)
`extensions/evol.ts` reporta la fase del pipeline (`state.json`) al registro ODD heredado con `oddPhaseRegistry.infer` (tabla de `lib/evol-odd-phase-alias.ts`: briefing→authorizing, spec→deciding, plan→planning, build→implementing, qa→checking, retro→closing; `done` no reporta) en `session_start` y en `agent_start` (el registro se limpia en cada turno). Es *inferida*: la actividad de herramientas puede refinarla y no pisa un reporte explícito. No se tocó el esquema de `gentle_odd_phase` (sin coste de prompt, R14) ni la inferencia heredada. Fuera de un proyecto no reporta; un `state.json` dañado no rompe la sesión. Prueba en `tests/evol-session.test.ts` (7 en total).

## T6 — CLI (hecho en parte)
- `evol-driven --help` y `evol-driven evol` muestran los comandos de evol (actos humanos y resto) en el idioma de la sesión (claves `cli.help.*`).
- Pruebas de proceso real (`tests/evol-cli-bin.test.ts`): ayuda es/en, despacho de `status`/`memoria`/`doctor` en forma directa y bajo `evol`, comando desconocido → exit 2.
- **Decisión D12 por defecto (sin respuesta de la persona):** se conservan los alias directos (`evol-driven status`) y también `evol-driven evol <comando>`; `approve` y `next` funcionan en ambas formas y siguen exigiendo terminal. Retirar los alias es un cambio de una línea (`EVOL_SUBCOMMANDS`).
- **No hecho:** unificar `setup`/`doctor` con el instalador (D16) y el binario `gentle-ai` (E10): `evol-driven setup` sigue siendo el del instalador heredado; `doctor` es el de evol. Queda en E10.

## T7 — Autorización, terminal real, concurrencia y recuperación (hecho)
`tests/evol-authorization.test.ts` (6) corre el **ejecutable real** con una **pseudo-terminal real** (`tests/helpers/pty_run.py`) y mira los archivos del gate, no solo el código de salida:
- terminal en ambos lados y nombre equivocado: no aprueba, el gate-log no cambia (exit 1);
- terminal en ambos lados y nombre correcto: la aprobación queda firmada y **no avanza**; `next` sin terminal se niega (exit 3) y sin cambios; con terminal avanza a `spec`;
- terminal solo en stdin, solo en stdout o ninguna, con `approve`, `next` y `--sin-interrogar`: exit 3, sin entradas nuevas;
- hijos del agente (sh, node, tuberías, `yes |`, `--yes`, `evol approve`): ninguno aprueba ni avanza;
- el guardián de `tool_call` nombra la terminal de la persona en las grafías de shell y `script -qc`; las herramientas solo declaran el efecto `lee`.
En `tests/evol-extension.test.ts` (+3): concurrencia (todas las herramientas a la vez, 4 veces: `state.json` y gate-log idénticos byte a byte), recuperación (`state.json` dañado → error claro sin pila, nunca PASS; reparado, responde) y caída de Engram (`executeTool` falla: nada se confirma y el evento sigue pendiente). Cubre en E7 la ruta de E5 con Engram caído **simulada**; con `gentle-engram` real sigue NO VERIFICADO (E11).
Concurrencia, truncamiento, rollback y recuperación **del propio gate** ya están probados en E4a (T06–T10, `evol-gate-controller.test.ts`); no se duplican.
**Límite que no se oculta (D22, S5):** un proceso del mismo usuario puede fabricar una pty (`script`, `python pty`) y escribir el nombre de la fase; el guardián de texto no lo detecta en todas las grafías (la prueba lo reconoce: `pty.spawn` no se afirma bloqueado). Lo impide el sandbox del SO con el controlador fuera, que la CLI sola no sustituye; su validación con bubblewrap es de E0-S/E4a y de la CI de E11.

## T8 — Presupuesto de prompt (R14) y cierre
Medido con `docs/fusion/scripts/medir-herramientas-evol.mjs` (18 declaraciones: nombre, descripción traducida y esquema). Tokens: **proxy NVIDIA, no Claude** (exacto con Claude: NO VERIFICADO); se envió solo texto del producto.

| Texto | Bytes | Tokens (proxy) |
| --- | --- | --- |
| Declaraciones evol en | 3.962 | 946 |
| Declaraciones evol es | 4.075 | 993 |

Las herramientas **solo se encienden en proyectos evol** (`session_start`); fuera de ellos el prompt no cambia, y los topes de `orchestrator-prompt-budget` (núcleo y núcleo + declaraciones comunes) no se tocan. **Dentro de un proyecto evol, el total supera el tope D50 de «núcleo + declaraciones» si esas 18 se cuentan en él:** en 16.857 + 3.962 = 20.819 B (tope 16.859); es 10.872 + 7.625 + 4.075 = 22.572 B (tope 19.900). Esto es una **decisión pendiente de la persona**, no resuelta aquí:
- (a) topes propios para proyectos evol (el contenido evol ya es de carga diferida en `orchestrator-evol.md`);
- (b) recortar descripciones (hay margen: el esquema de las 7 herramientas de código es la parte más grande);
- (c) declararlas detrás de codemode (`hideBehindCodemode`/`prepareLoadout`, patrón ya usado por `gentle_guide`): costo ≈ 0 en el prompt, accesibles por `tools.evol_*`.
**Aplicada la opción (c) por decisión de la persona.** Cada herramienta evol lleva `prepareLoadout: hideBehindCodemode(nombre)`: con `codemode` en el loadout la declaración sale del prompt por turno y la herramienta sigue activa y se llama como `tools.evol_*`; sin codemode queda declarada (no hay otra ruta). Una línea de ruta (`tool.route`, es/en, ≈ 200 B, solo mientras están ocultas y dentro de un proyecto evol) dice dónde están. Con codemode el costo de declaraciones evol baja de 3.962 B a 0 y se añade la línea; los topes de D50 vuelven a cumplirse. Prueba en `tests/evol-extension.test.ts` (ocultas con codemode, declaradas sin él, línea una sola vez, nada fuera de un proyecto). **Sin codemode** el costo sigue siendo el medido arriba; es el caso de sesiones sin ese modo.

## Criterios de E7 frente a la evidencia
| Criterio | Evidencia |
| --- | --- |
| Herramientas del agente con contrato (permisos, efectos, errores, timeout) | `lib/evol/agent-tools.ts`; `tests/evol-agent-tools.test.ts` (6) |
| El agente no aprueba ni avanza, por herramienta, comando, hook ni hijo | `evol-agent-tools`, `evol-extension`, `evol-session` y `evol-authorization` (pty real) |
| Comandos `/evol*` de solo lectura salvo checkpoint/handoff (Log, de la persona) | `tests/evol-session.test.ts` |
| Hooks informan y no conceden; `tool_call` complementa y no es frontera (D22) | `lib/evol/guard.ts`; límite declarado en T4 y T7 |
| Fase evol en el rótulo por el registro heredado (D55) | T5; prueba en `evol-session` |
| CLI: ayuda es/en, despacho, desconocido → exit 2 | `tests/evol-cli-bin.test.ts` |
| TTY real, hijos, concurrencia, recuperación, Engram caído (simulado) | T7 |
| Empaquetado y runtime | `check:runtime-modules` coincide (157 módulos); `verify-package-files` registra `extensions/evol.ts` y los 3 módulos nuevos |

## No hecho / abierto (sin ocultar)
- Presupuesto sin codemode: las declaraciones evol cuestan lo medido (3.962 B en); queda como límite documentado.
- `setup`/`doctor` unificados con el instalador y el binario `gentle-ai`: E10 (D16).
- D12: alias directos conservados por defecto; la persona puede retirarlos.
- E5 con `gentle-engram` real caído a mitad de sesión: simulado; real, E11.
- Sandbox con bubblewrap validando que un proceso del agente no fabrique una pty: E0-S/E4a y CI de E11; la CLI sola no lo impide.
- `tests/evol-theme.test.ts` TS2339 (error de tipos previo, no de E7).

APROBACIÓN HUMANA: CONCEDIDA el 2026-12-19 (cierre de E7; commit en `fusion/e7-extension`).
