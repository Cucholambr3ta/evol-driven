# E8 — Agentes por disciplina: informe

Fecha: 2026-12-19 · Rama: `fusion/e8-agentes` (sobre `fusion/e7-extension`) · Requisitos: R9, R23, R25 · Decisiones: D13, D18, D22, D43
Plan por tramos: `e8-plan.md`.

```text
ETAPA: E8 — Agentes por disciplina
ESTADO: Cerrada (aprobada por la persona el 2026-12-19)
OBJETIVO: 35 agentes generados de forma determinista, configurables por proyecto bajo techos de permisos, con contrato de entrada/salida, coordinación concurrente y presupuestos.
```

## Qué se entrega
| Pieza | Archivos | Qué hace |
| --- | --- | --- |
| Techos y esquema | `lib/evol/agents/{policy,config}.ts` | Techo global y por rol; `agentes.<ID>`; resolución rol→disciplina→proyecto; rechaza (no recorta) toda escalada |
| Generador | `lib/evol/agents/generate.ts`, `scripts/build-evol-agents.mjs` | 35 agentes × 2 idiomas = 70 archivos en `assets/evol-agents/`, deterministas; `--check` en `prepack` |
| Instalación y apagado | `agents/{install,switch}.ts`, `evol-driven agents list|install|enable|disable` | Instala en `.pi/agents/` desde el controlador; apagar un obligatorio es acto humano firmado (D43) |
| Gate | `lib/evol/pipeline.ts` (`verifyPhase`), `doctor` | Un obligatorio apagado sin registro firmado bloquea la verificación |
| Contrato | `agents/contract.ts` | Entrada que solo estrecha; salida validada (estados SUCCESS/PARTIAL/BLOCKED/FAILED) |
| Coordinación | `agents/coordinator.ts` | Concurrencia acotada, propiedad temporal de rutas, presupuestos, cancelación, aislamiento de fallos, parada ante violación de alcance |

## Criterios «Terminado» del plan frente a la evidencia
| Criterio | Evidencia |
| --- | --- |
| `build-evol-agents.mjs --check` verde | `tests/evol-agents-assets.test.ts`: verde; ciclo falta/edición/sobrante/reparación |
| 35 agentes generados | `tests/evol-agents.test.ts` (35, nombres únicos, determinismo, front matter que lee el descubrimiento real de Pi, 70 archivos) |
| Overrides válidos aceptados | `evol-agents.test.ts` y `evol-agents-config.test.ts` |
| Escaladas de permisos rechazadas | permiso, herramienta, shell, presupuesto, herramienta inexistente, campos extra, ids desconocidos; al **cargar** la configuración y al resolver |
| Agentes de lectura sin escritura | por defecto, en el archivo generado, en el techo, al bajar un agente a lectura y en la salida (`read_only_wrote`) |
| Seguridad y verificador solo lectura | sin `edit`, `write`, `apply_patch` ni `bash`; apagarlos exige acto humano firmado (prueba con terminal, con confirmación errónea, con log alterado y con clave perdida) |
| Fallos y cancelaciones comprobados | `evol-agents-coordinator.test.ts` (11; repetida 6 veces): fallo aislado sin texto de error, cancelación externa, presupuestos de segundos/turnos/tokens, hijo que ignora la señal, parada por violación de alcance |

## R23 (inyección) y R25 (presupuestos)
- **R23:** las instrucciones del proyecto van en un bloque cercado, como dato por debajo de las reglas, sin caracteres de control y sin poder salir del bloque; las respuestas de los hijos son datos (se les quitan los controles, sus recomendaciones nunca se ejecutan); ninguna configuración ni respuesta amplía herramientas, archivos o presupuesto (prueba de intersección en la entrada).
- **R25:** techos de presupuesto por rol y global; concurrencia acotada; profundidad de delegación ≤ 2; delegación circular rechazada; cancelación al agotarse. **Prompt (R14):** los nombres y descripciones de agentes **no** se enumeran en las declaraciones de herramientas (`list_agents` los da bajo demanda), así que instalar los 35 no cambia el costo del prompt base; el contrato de salida va en el cuerpo de cada agente, que solo carga el hijo.

## Convivencia (D18)
Los agentes heredados `gentle-ai-explore/worker/verify`, `jd-*` y `review-*` no se tocan; los de evol se llaman `evol-<id>`; prueba: descubrimiento conjunto sin errores ni nombres repetidos. `agents install` solo gestiona `evol-*.md`.

## Decisiones aplicadas (revertibles)
1. Verificador y seguridad **sin `bash`** (un shell puede escribir). Si deben ejecutar pruebas, lo hará el controlador en su sandbox (D40).
2. Rechazar escaladas en vez de recortarlas.
3. Exclusión de escritores por **propiedad de rutas**, no por worktrees.
4. Las herramientas de memoria no se ofrecen a los subagentes.

## Límites y pendientes (sin ocultar)
- **Ejecutor real no conectado:** el coordinador recibe el lanzador de hijos por inyección; su conexión con el lanzador de subagentes de Pi (y con un proveedor real) es de E11. NO VERIFICADO: ejecución de un subagente generado con proveedor real, que sus herramientas `evol_*` estén disponibles en el hijo, y su costo real en tokens.
- La evidencia de **comandos y herramientas** de una respuesta no se puede comprobar aquí: se devuelve como «no verificada».
- Un agente de solo lectura **sin shell** no puede ejecutar pruebas por sí mismo (decisión 1).
- Aislamiento por worktree para escritores: mejora si E11 lo exige.
- Heredado: `setup`/`doctor` con el instalador (E10); Engram real caído (E11); bubblewrap contra pty fabricada (E0-S/E4a/E11); tokens exactos con Claude (NO VERIFICADO).

APROBACIÓN HUMANA: CONCEDIDA (2026-12-19). Suite completa: 12.632 pruebas, 0 fallos; provider-contract y runtime-harness en verde.
