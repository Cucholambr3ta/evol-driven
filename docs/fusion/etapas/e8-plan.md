# E8 — Agentes por disciplina: plan de ejecución

Autorizada por la persona el 2026-12-19. Rama `fusion/e8-agentes` (sobre `fusion/e7-extension`). Requisitos: R9, R23, R25. Decisiones: D13, D22, D34, D35, D43.
Contrato: `plan fusion v2.md` §10 y E8. Cada tramo se reporta y espera tu «sí» para el siguiente.

## Tramos
| Tramo | Contenido | Terminado cuando |
| --- | --- | --- |
| **T1 Modelo y techos** (hecho) | `lib/evol/agents/{policy,config,generate}.ts`: techos globales y por rol, esquema `agentes.<ID>`, resolución rol→disciplina→proyecto, generador determinista de 35 agentes | `tests/evol-agents.test.ts` (9): 35 agentes, determinismo, solo lectura, overrides válidos, escaladas rechazadas, obligatorios, instrucciones como dato |
| **T2 Script y activos** (hecho) | `scripts/build-evol-agents.mjs --check/--write`, agentes generados en `assets/evol-agents/<idioma>/`, registro en runtime y `verify-package-files`, descubrimiento por Pi sin escribir en `.pi/agents` desde el agente | `--check` verde; los 35 empaquetados |
| **T3 Sección `agentes` en `evol.config.json`** (hecho) | Esquema en `config.ts`, doctor la valida, entra en el hash aprobado (D43), apagar un obligatorio = acto humano registrado (`evol-driven agents disable`, TTY) | Escaladas y apagados sin acto humano rechazados con prueba real |
| **T4 Contrato de subagente** (hecho) | Entrada/salida estructurada (§10.3), validación de la salida (typebox), instrucciones del agente como dato, evidencia observada | Salidas malformadas, mentirosas o con acciones no pedidas rechazadas |
| **T5 Coordinación, presupuesto y cancelación** (hecho) | Ejecución concurrente acotada, presupuestos (turnos/segundos/tokens) y cancelación, fallos aislados | Fallos y cancelaciones comprobados; sin estado compartido corrupto |
| **T6 Cierre** | Convivencia con `gentle-ai-explore/worker/verify`, `jd-*`, `review-*` (D18), R14/R25, informe, trazabilidad | Informe E8 con evidencia; suite completa |

## Decisiones de diseño que tomé en T1 (revertibles)
1. **Verificador y seguridad: sin `bash`.** «Solo lectura» no es compatible con un shell, que puede escribir. Si el verificador debe ejecutar pruebas, lo hará el controlador en su sandbox (D40), no su propio shell. El agente heredado `gentle-ai-verify` sí usa bash con comandos exactos; se mantiene para su función (no es un agente de disciplina).
2. **Rechazar, no recortar.** Una configuración que pide más que el techo falla con el campo y el motivo.
3. **Analista y arquitecto sin `bash`** (escriben documentos, no ejecutan); constructor sí (`apply_patch` y `bash`); operaciones sin `bash` por defecto pero dentro de su techo.
4. **Los agentes se generan por idioma** (D5) y las instrucciones del proyecto van en un bloque cercado como dato subordinado.
5. **Las herramientas de memoria no se ofrecen a subagentes** (enviarían datos a Engram).

## T2 — hecho (2026-12-19)
`scripts/build-evol-agents.mjs --write|--check` genera los **35 agentes por idioma** (70 archivos) en `assets/evol-agents/<en|es>/evol-<id>.md`; `--check` falla ante archivos que faltan, editados o sobrantes y `--write` los repara y borra los sobrantes. Scripts de paquete `build:evol-agents` y `check:evol-agents` (este último entra en `prepack` y `prepublishOnly`). Los 70 archivos están en `verify-package-files`. `tests/evol-agents-assets.test.ts` (3): `--check` verde sobre el paquete, ciclo falta/edición/sobrante/reparación sobre un directorio temporal (`EVOL_AGENTS_OUT`), y el **descubrimiento real de Pi** (`discoverAgentsIn`) lee los 35 agentes de cada idioma sin errores.
Son los agentes por defecto (sin configuración del proyecto). La sección `agentes.<ID>` del proyecto se aplica al **instalar** los agentes en el proyecto (T3), desde el controlador y no desde el agente, porque `.pi/agents` es de solo lectura dentro del sandbox (S2/S6).

## T3 — hecho (2026-12-19)
- `evol.config.json` acepta `agentes.<ID>` (esquema de `lib/evol/agents/config.ts`); `parseConfig` lo valida contra los techos del rol al cargar, con ids heredados canonicalizados (D15). Entra en el hash de toda aprobación como el resto del archivo (D43).
- `lib/evol/agents/switch.ts`: apagar/encender un agente es **acto humano firmado**: `evol-driven agents disable|enable <ID>` exige terminal y escribir el ID; se firma en el gate-log (`agente-apagado:<ID>` / `agente-encendido:<ID>`) antes de escribir la configuración y rebobina la fase como las disciplinas. Un `activo: false` en un agente obligatorio **sin ese registro firmado** se rechaza (`install`, `doctor`); un log que no verifica no aprueba nada. Con la clave perdida y un log ya escrito no se crea una cadena nueva: el acto se rechaza.
- `lib/evol/agents/install.ts` + `evol-driven agents install|list`: escribe los agentes activos en `.pi/agents/` desde la configuración del proyecto (idempotente; solo gestiona `evol-*.md`; no toca agentes ajenos; omite los apagados).
- `doctor` informa los agentes activos y los techos; empaquetado: 5 módulos nuevos en runtime (162 generados). Se detectó y corrigió que sin ellos el ejecutable no arrancaba.
- Pruebas: `tests/evol-agents-config.test.ts` (7), `tests/evol-agents.test.ts` (10).
- **Pendiente para T6:** que `verify` (la verificación de fase) también bloquee un agente obligatorio apagado sin registro; hoy lo rechazan `install` y `doctor`.

## T4 — hecho (2026-12-19)
`lib/evol/agents/contract.ts` (plan §10.3, §10.4):
- **Entrada** (`buildSubagentInput`): solo **estrecha**. Herramientas = agente ∩ padre ∩ petición; presupuesto = mínimo de los tres; archivos ya dentro de los del padre (glob igual, archivo literal que un glob del padre cubre, o glob bajo un `dir/**` del padre; lo demás se trata como más amplio); rechaza agente apagado, fase donde no aplica, delegación circular, cadena de más de 2 niveles, tarea vacía, rutas absolutas/`..`/caracteres de control y un agente de solo lectura sin lista de archivos. `limitsOf` entrega a los hijos lo recibido.
- **Salida** (`validateSubagentOutput`): objeto JSON único (o un bloque cercado), esquema estricto sin campos extra y con topes de tamaño, estados `SUCCESS|PARTIAL|BLOCKED|FAILED`. Rechaza con motivo: prosa alrededor, otra ejecución (`runId`), archivos fuera de alcance o de `.evol/`, **un agente de solo lectura que dice haber cambiado algo**, SUCCESS sin evidencia / con bloqueos / con hallazgos críticos o altos, BLOCKED sin motivo, FAILED sin motivo, y evidencia de archivo que no existe. Evidencia de comando o herramienta se devuelve como **no verificada**, no se confía. Quita caracteres de control; recomendaciones y próximo paso se conservan como texto y **nunca se ejecutan**.
- Los agentes generados dicen ahora el mismo contrato (campos y estados del plan) y se regeneraron los 70 archivos.
- Pruebas: `tests/evol-agents-contract.test.ts` (10). Módulo registrado en runtime (163 generados) y en `verify-package-files`.
- Nota de tipos: `SubagentOutput` se escribió a mano porque `Static<>` de una unión de literales construida desde un arreglo sale `never` en este proyecto (sin `strictNullChecks`).

## T5 — hecho (2026-12-19)
`lib/evol/agents/coordinator.ts` (`runSubagents`, sin Pi: el ejecutor real se inyecta; su conexión con el lanzador de hijos de Pi queda para E11, donde hay proveedor real):
- **Concurrencia acotada** (`maxConcurrent`, 3 por defecto) y **resultados en el orden de las tareas**.
- **Propiedad temporal de archivos:** dos escritores cuyos archivos pueden solaparse (comparación conservadora por prefijo literal) no corren a la vez; escritores disjuntos y lectores no esperan.
- **Presupuestos** de segundos, turnos y tokens: al agotarse se aborta al hijo (señal) y el resultado dice por qué (`BLOCKED` por presupuesto). Un hijo que ignora la señal **no retiene el lote** (carrera con el aborto).
- **Aislamiento de fallos:** un hijo que lanza error no afecta a los demás y **su mensaje no llega al resultado** (sin pila ni texto).
- **Cancelación externa:** detiene lo que corre, no arranca nada más e informa de todas las tareas.
- **Violación de alcance detiene el lote** (`file_not_allowed`, `file_outside`, `read_only_wrote`, `evidence_path`): los hermanos en marcha se abortan y los de la cola no empiezan. Un rechazo que no es de alcance (p. ej. prosa) no detiene el lote.
- Toda respuesta pasa por `validateSubagentOutput` antes de contar; la rechazada se informa como rechazada con sus motivos.
- Pruebas: `tests/evol-agents-coordinator.test.ts` (11; repetidas 6 veces sin fallos intermitentes).
- **Límite declarado:** los hijos comparten el árbol de trabajo; la exclusión es por propiedad de rutas, no por worktrees (el plan permite «aislamiento equivalente cuando corresponda»); worktrees por agente de escritura quedan como mejora si E11 lo exige.
