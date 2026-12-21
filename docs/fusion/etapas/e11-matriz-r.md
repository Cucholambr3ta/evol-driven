# Matriz R1–R28 y límites de 0.1.0 (E11 T6)

Fecha: 2026-12-20. Rama `fusion/et-tower-nexus` (CI en `ci/t6-matriz`, sin PR ni merge). **Cierre de E11: lo aprueba la persona.**

Estados: **Cumple** = hay evidencia ejecutada que cubre el requisito; **Parcial** = una parte verificada y otra no; **No verificado** = no se comprobó aquí; **Acto humano** = no se puede automatizar.
Evidencia de CI: la matriz de tres sistemas (`evol-matriz.yml`, run 50637265170): Ubuntu 660/666, macOS 659/666, Windows 648/666 pruebas pasan, 0 fallos, el resto omitidas con motivo. `ci.yml` (heredado, alineado en T6: ramas `ci/**` y `workflow_dispatch`, sin exigir el binario de revisión, E2E empaquetado con el nombre real del paquete): run 50639157585 verde, con `pnpm test` completo, `typecheck`, `check:runtime-modules`, contenido del paquete e instalación empaquetada en Ubuntu, el trabajo de macOS, los dos de Windows y el instalador en los tres. `review-routing-focused-windows` solo corre en pull requests (omitido).

| Req | Estado | Evidencia | Límite / brecha |
| --- | --- | --- | --- |
| R1 Paquete, marca y bin | Parcial | `package.json`: `evol-driven` 0.1.0, bin `evol-driven`, `engines.node >=24`; `package-manifest`, `evol-driven-brand`; instalación desde el tarball (T5) | Variables `GENTLE_*` y archivos internos `gentle-*` siguen (renombrado gradual, E1) |
| R2 Marca visible | Parcial | README es/en con la marca Evol; temas y activos Evol; Tower Nexus sin marca Gentle (ET) | `docs/readme-reference.md` conserva 144 menciones a `gentle-shell`/`gentle-pi`: **sin reescribir** |
| R3 Sin telemetría | Parcial | `network-policy.test.ts` (estática, lista de destinos) | Sin prueba dinámica de red; los módulos de telemetría heredados siguen en el árbol |
| R4 Revisión nativa opcional | Parcial | `setup` sin `gentle-ai` (T20b, E10); T31 en `evol-cli`; `ci.yml` ya no exige el binario | Revisión **con** binario no ejecutada (descarga no autorizada) |
| R5 Trazabilidad de pruebas portadas | Cumple | Inventarios `pruebas-origen/destino.json`; informes E4b–E4d; 63 suites `evol-*` verdes en 3 SO | — |
| R6 Gate humano compatible 0.5 | Parcial | `evol-gate-controller`, `evol-compat-v050` (T10), `evol-authorization`, T29; `approve`/`next` sin terminal → salida 3 | `approve`/`next` interactivos son actos humanos: **no ejecutados**; T01/T02 con bubblewrap y pty reales solo como sondas (S6). Las 3 pruebas de terminal real están omitidas en Windows |
| R7 Engram y journal | Parcial | E5; T5 con `gentle-engram` real y Engram aislada (`mem_save` por el runtime) | Engram real cayó a mitad de sesión en E5/E7; reconciliación probada con puerto simulado |
| R8 Flujo y continuidad | Parcial | `evol-flow-e2e`, `evol-work-flow`, `evol-continuity`; T5 pasos 1–3, 7 | T24 (caso crítico) sin prueba con ese nombre |
| R9 Agentes por disciplina | Parcial | `evol-agents*` (E8): techos, contrato, generador `build-evol-agents --check` | Coordinador con el lanzador real de subagentes de Pi y proveedor real: no verificado |
| R10 Skills | Parcial | `evol-skills-*` (auditoría, aprobación por contenido, portón, catálogo de 64) | Auditoría con `gitleaks`/`semgrep` reales y **aprobación de las 64 skills: acto humano**; evals con modelo no verificados |
| R11 i18n es/en | Parcial | Catálogos paritarios, `evol-core-es`, `evol-e4c-english`, E3 | Traducciones sin revisión humana; skills heredadas (16) y docs heredadas solo en inglés |
| R12 Setup y doctor | Parcial | `evol-setup`, `evol-doctor` (solo lectura), `evol-driven init`; T5 | Setup con Pi/`npm` reales probado en T5 solo en Linux; `doctor` sin detectar `gentle-engram` |
| R13 Compatibilidad 0.5 | Parcial | `evol-compat-v050` (6): log del código 0.5.0 real verifica, clave adoptada | Fixture reconstruido a mano salvo el gate-log; E2E paso 10 con fixture |
| R14 Presupuesto de prompt | Parcial | `prompt-budget-per-language.test.ts`, topes D50 | Tokens exactos con el tokenizador de Claude: **no verificado** (medición proxy) |
| R15 CI de 3 SO, Node 24 | Cumple (con omisiones nombradas) | `evol-matriz.yml` verde en Ubuntu, macOS y Windows; fallo cerrado D39 en `evol-cli` (`protectedModeSupport`) | Omitidas en Windows: terminal real, bwrap, VectorCraft, DOCX/PDF, herramientas reales, enlaces simbólicos (4), nombres con caracteres de control (3) |
| R16 Docs, dependencias y avisos | Parcial | README es/en, `docs/evol/{flujo,referencia,seguridad}` es/en, `DEPENDENCIES.md`, `CHANGELOG.md`, `THIRD_PARTY_NOTICES.md`, `TRADEMARKS.md`; `evol-docs`, `evol-dependencies` | Faltan guías de usuario de privacidad, compatibilidad y recuperación; `readme-reference.md` sin reescribir |
| R17 Frontera de seguridad | Parcial | `protected.ts` (solo Linux, bwrap), `guard.ts`, D22–D41; `evol-cli` T30/T31 | Validación con bubblewrap y proveedor real: no ejecutada aquí; `init` dentro del sandbox no probado |
| R18 Integridad del gate | Cumple | `evol-gate-controller` (T04–T09: truncamiento, concurrencia, recuperación tras caída, anclaje), `evol-recovery`; verde en los 3 SO | Misma UID fuera del modelo de amenazas (D41), documentado |
| R19 Memoria reconciliable | Parcial | `evol-memory`, E5 | Engram real: ver R7 |
| R20 Privacidad | Parcial | `privacidad.md`, retención D49 | Sin guía de usuario ni prueba E2E del ciclo de vida de datos |
| R21 Dependencias fijadas | Parcial | Pi 1.8.0 exacto (peers y lockfile, `npm` lo impone), SBOM CycloneDX determinista = lockfile (`--check` en los 3 SO), `evol-dependencies` | 24 componentes con licencia NOASSERTION; hash del tarball = SBOM no verificado (solo inventario = lockfile); integridad de binarios de setup sin verificar al instalar |
| R22 Recuperación | Parcial | `evol-recovery`: clave perdida (`backup-key`/`restore-key`), `state.json` alterado, log antiguo | `state.json` y configuración sin comando de restauración; compensación de efectos externos |
| R23 Inyección de instrucciones | Parcial | Evals deterministas (E9), detector de instrucciones, T13 | Corrida con modelo: no verificada |
| R24 Matriz completa | Cumple | Este documento + `trazabilidad.md` + CI | `trazabilidad.md` (generada en E0) sigue sin evidencia por caso: R25 sin decisión y 10 requisitos sin caso crítico |
| R25 Presupuestos | Parcial | E6/E8 (topes de prompt y de agentes) | T27 sin prueba con ese nombre; sin decisión asociada |
| R26 Tarball reproducible | Parcial | `verify-package-files` (en CI), E2E desde el tarball (T5, 2.484 archivos), `test:packed-package` verde en `ci.yml` (la parte del binario local se omite: no hay postinstall, D18) | F6 cerrado (2026-12-20): el tarball ya no incluye `tests/` ni `docs/` (4,8 MB comprimidos, 1.515 archivos); los enlaces de los README a `docs/` apuntan al repositorio |
| R27 Cero hallazgos críticos/altos | No verificado | Informes por etapa, `riesgos.md` | Sin barrido final consolidado de seguridad |
| R28 Publicación bloqueada + auditoría | Acto humano | `private: true`; `publish.yml` solo en el repositorio upstream (T28 en `package-manifest`) | Auditoría final independiente (D36): de terceros |

## Hallazgos abiertos de T5/T6 (con dueño)

- **F4:** mensaje engañoso («código de salida 0») al reintentar `setup` justo tras interrumpirlo (el bloqueo de `settings.json.lock` de Pi dura ~10 s).
- **F5:** textos heredados («Gentle Shell», `gentle-ai`, `~/.gentle-shell`) en el desinstalador propio.
- **F6 (cerrado):** `tests/` y `docs/` salen del campo `files`; el verificador ya no exige esos archivos. Ningún código en `lib/`, `bin/` ni `extensions/` los lee en ejecución; `test:packed-package` pasa.
- **Windows:** enlaces simbólicos (rechazo al leer documentos y `QA_REPORT.md`, borrado de enlaces de skills revocadas) sin verificar en ese sistema.
- **Inestabilidad bajo carga (E11):** 8 pruebas heredadas que pasan aisladas (ver `e11-plan.md` §D).

## Qué no se hizo y por qué

No se ejecutó ninguna aprobación ni avance de fase (actos humanos, CLAUDE.md §3), no se usó un proveedor de modelo real, no se descargó el binario `gentle-ai`, no se publicó y no se empujó a `main`. Los commits siguen sin PR.
