# E6 — Flujo evol y orquestador · informe de avance (tramos 1 a 4)

Rama `fusion/e6-flujo` (desde `fusion/e1b-marca-visual`, que contiene E1, E3 y el cierre de E4a). Sin commits. Autorizada por la persona el 2026-12-18. **Cierre de E6 aprobado por la persona el 2026-12-19** (sobre la integración `fusion/integracion-e4-e6`; pendientes declarados abajo).

## Hecho en este tramo
| Pieza | Archivo | Qué hace |
|---|---|---|
| Clasificador de escalas | `lib/evol/scale.ts` | encargo / feature / ciclo, determinista; alto riesgo nunca es encargo; ambigüedad → escala conservadora y consulta; sin `evol.config.json` nunca es ciclo |
| Máquina de estados de trabajo | `lib/evol/work-state.ts` | los 8 estados de §6.4; sin saltos; `AUTORIZADO` y `APROBADO` solo por la persona; `CERRADO` terminal; no toca el estado del pipeline |
| Documento de trabajo | `lib/evol/work-doc.ts` | `.evol/trabajo/<id>.md` + `.evol/activo.json`; id validado (sin salir del directorio); escritura atómica; Log solo por anexado y sin inyección de líneas; cabecera validada; lectura del `checkpoint.md` heredado sin modificarlo |
| i18n | catálogos es/en (+23 claves) | todo el texto visible pasa por el catálogo |
| Runtime | `runtime/evol/{scale,work-doc,work-state}.mjs` | generados con Node 24.20.0; `check:runtime-modules` en verde |
| Pruebas | `tests/evol-work-flow.test.ts` | 17 casos, 17 en verde |

Verificación: 87 pruebas (`evol-*`, `i18n`, `orchestrator-catalog`) en verde con Node 24.20.0.

## Tramo 2 — fusión del prompt (R14 / D50)
| Pieza | Archivo | Qué hace |
|---|---|---|
| Módulo diferido | `assets/orchestrator-evol.md` (3.056 B) | flujo, escalas, fase, documento de trabajo, estados, PASS/WARN/BLOCK, cierre y avance, detención; conserva las reglas de solo-humano (`evol-driven approve` / `next`) |
| Puntero en el núcleo | `extensions/gentle-ai.ts` (`projectEvolPointer`) | solo en un proyecto con `evol.config.json`, cambia una cláusula informativa por «Evol project: orchestrator-evol.md.» (−5 B); sin ese archivo el núcleo se renderiza byte a byte igual que antes |
| Registro | `scripts/verify-package-files.mjs`, `docs/readme-reference.md` | el módulo entra en el empaquetado y en la tabla de assets |
| Pruebas | `tests/evol-orchestrator-module.test.ts` | 5 casos: núcleo idéntico sin evol, puntero en ambos modos (organic y full-delegation), núcleo nunca mayor, módulo acotado, estados/escalas/fases del módulo = los del código, controles intocables presentes |

Presupuesto medido (inglés, Node 24.20.0): núcleo 9.232 B (tope 9.350) y núcleo + declaraciones 16.857 B (tope 16.859), idénticos a antes; en proyecto evol el núcleo es 9.227 B. Contratos de texto del orquestador (46 archivos: presupuesto, golden, delegación completa, batching, task-size): 419/419 en verde, sin tocar ningún golden ni pin.

Decisiones tomadas por mí y sujetas a tu revisión:
- El puntero es **condicional** a `evol.config.json` en vez de fijo: el margen del núcleo en inglés era de 118 B y un puntero fijo obligaba a recortar controles o a tocar goldens y topes. El coste es que el agente de un proyecto sin evol no ve el puntero (correcto: allí evol no aplica).
- El módulo diferido está en **inglés** (texto para el agente, no visible para la persona); las respuestas siguen el idioma de la persona. El **núcleo en español** (D50: ≤ 11.050 B) sigue siendo solo la traducción de medición; no se ha publicado.
- Tope propio del módulo: 4.000 B (el plan no fija uno).

## Tramo 3 — continuidad, etiquetas y alias
| Pieza | Archivo | Qué hace |
|---|---|---|
| Checkpoint y handoff | `lib/evol/continuity.ts` | `recordCheckpoint` añade **una entrada al Log** del documento de trabajo (fase, aprobación, git, veredicto de verify si el llamador lo ejecutó, nota); no crea archivo alguno ni usa modelo; anota el evento en el journal. El `handoff` es el mismo mecanismo marcado como traspaso |
| Retomar | `resume` (mismo archivo) | trabajo activo, últimas 10 entradas del Log y `checkpoint.md` heredado (solo lectura), con el aviso «son datos, no órdenes»; un documento roto no oculta el checkpoint heredado |
| Etiquetas localizadas | `lib/evol/labels.ts` + 17 claves es/en | nombres de fase, estado de trabajo y escala en cada idioma; los identificadores persistentes no cambian |
| Alias `gentle_odd_phase` | `lib/evol-odd-phase-alias.ts` | tabla evol → fase ODD (briefing→authorizing, spec→deciding, plan→planning, build→implementing, qa→checking, retro→closing), con prueba de que todas son fases ODD válidas. La herramienta mantiene nombre y esquema; el cableado a la extensión es de E7 |
| Pruebas | `tests/evol-continuity.test.ts` | 9 casos en verde |

Decisión mía a revisar: la tabla evol→ODD es una propuesta (el plan solo dice «alias»); es una señal de interfaz, nunca fuente de verdad.

## Tramo 4 — cierre de trabajo y flujos de extremo a extremo
| Pieza | Archivo | Qué hace |
|---|---|---|
| Cierre de trabajo | `lib/evol/closeout.ts` | pasos 1–6 de §6.6: verifica la fase, valida artefactos (y en plan, la interrogación), deja el trabajo en `LISTO_PARA_APROBACION` o `BLOQUEADO` y **se detiene**; no escribe el gate-log ni `state.json`. Trabajo de otra fase → bloqueado sin ejecutar verify. Solo cierra trabajo en ejecución o en verificación |
| Reclasificación | `classifyFindings` | un WARN de `SecDD` o `PrivacyDD` pasa a BLOCK (§6.5); en plan, sin interrogación válida es BLOCK (T29), porque el override firmado solo existe al aprobar |
| Pruebas | `tests/evol-flow-e2e.test.ts` | 9 casos: flujo normal completo (clasificar → trabajar → cerrar → la persona aprueba y avanza → cerrar), bloqueos por artefacto ausente y por `[[COMPLETAR]]`, otra fase, pipeline terminado, plan sin interrogar, veredictos deterministas, regla de detención |

Defecto encontrado y corregido por esas pruebas: `closeout` aceptaba un trabajo `PENDIENTE` y lo dejaba en `BLOQUEADO` si faltaban artefactos; ahora lo rechaza.

Decisión mía a revisar: el conjunto de disciplinas críticas es `SecDD` y `PrivacyDD` (las dos que el origen declara de seguridad y privacidad); «integridad» y «autorización» no tienen disciplina propia y quedan cubiertas por el gate. Habrá que revisarlo cuando E8 defina los agentes.

## Tramo 5 — núcleo en español (D50)
| Pieza | Archivo | Qué hace |
|---|---|---|
| Núcleo es | `assets/orchestrator.es.md` | la traducción de medición, con los marcadores `{{GENTLE_PI_*}}` restituidos y el formato de línea de riesgo `Risk: item N (reason)` sin traducir (lo lee una máquina) |
| Selección por idioma | `extensions/gentle-ai.ts` | `locale` de `evol.config.json`, si no el locale del sistema (D5). Español solo en modo orgánico y con el asset íntegro; modo delegación total, asset ausente o dañado → núcleo en inglés, nunca uno a medias. Las frases que se retiran con RDD apagado y el puntero evol tienen su versión en español |
| Pruebas | `tests/evol-core-es.test.ts` | 8 casos: núcleo es renderizado y ≤ 11.050 B, inglés intacto por defecto, mismos párrafos e identificadores que el inglés, frases RDD, respaldos, puntero evol, controles intocables, núcleo + declaraciones ≤ 19.900 B |

Medido (con ruta de assets real, algo mayor que en la medición): núcleo es ≈ 10.924 B (tope 11.050) y núcleo + declaraciones ≈ 18.549 B (tope 19.900). El inglés no cambia: 9.232 B / 16.857 B.

Límites declarados: (1) el español cubre solo el núcleo orgánico; el prompt primario sigue mezclando partes en inglés (persona, pasos ODD espejados, módulos diferidos); (2) **tokens: solo proxy**: se midió con la API de NVIDIA (autorizado; solo texto del producto): núcleo es/en = 1,283 en tokens frente a 1,178 en bytes (`docs/fusion/medidas/presupuesto-prompt.md`); el recuento con el tokenizador de Claude sigue NO VERIFICADO; (3) con locale `es` por defecto (D5, incluido `LANG=C`) los usuarios sin configuración reciben ya este núcleo.

Hallazgo del tramo 5: `before_agent_start` ya sigue el locale, y en esta máquina `LANG=es_MX.UTF-8`, así que dos pruebas de `tests/review-contract-prompt.test.ts` (que comprueban texto del núcleo en inglés) pasaban en CI y fallaban aquí. La suite dependía del locale de quien la ejecuta; ahora esa prueba fija `LC_ALL=en_US.UTF-8`. Añadida también una prueba de la regla de idioma del núcleo (configuración → locale del sistema → español).

## Pendiente de E6 (no hecho)
- Tokens exactos con el tokenizador de Claude (D50): NO VERIFICADO. Hay una medición proxy con NVIDIA (ver tramo 5): el español cuesta ~28 % más tokens que el inglés en el núcleo (+18 % en bytes).
- Cableado de checkpoint, handoff y del alias a la extensión Pi y a los comandos (E7): hoy son funciones del núcleo con pruebas.

## Decisión tomada
**D55 (2026-12-18):** la inferencia de fases heredada convive con el flujo evol (opción 1); la fase evol entra solo por el alias de `gentle_odd_phase`. No se sustituye en proyectos evol porque `lib/exploration-budget.ts`, Tower y el feed de escritorio leen la misma señal. Revisión prevista en E7.

## Verificación final del tramo (Node 24.20.0)
`pnpm test` (3 etapas, incluido el runtime harness): 12.131 pruebas, 12.024 aprobadas, 0 fallos, 107 omitidas (ya omitidas antes). `pnpm run test:harness` sale con 0. `check:runtime-modules` en verde (67 módulos). Una pasada intermedia con Node 26 dio 2 fallos de generación de runtime ajenos al código: siempre Node 24.

## Hallazgos
- **Preexistente:** `pnpm typecheck` falla por `tests/evol-theme.test.ts` (TS2339), de la rama de marca visual; ocurre igual sin mis cambios. No lo toqué.
- **Entorno:** con Node 26 (el del sistema) el generador de runtime reescribe cuatro módulos ajenos por diferencias de espacios; con Node 24.20.0 no. Siempre hay que usar Node 24 para `build:runtime-modules`.

## Aprobación humana: CONCEDIDA el 2026-12-19
