# Integración de E4b, E4c, E5, E4d y E6 en una rama común

Fecha: 2026-12-19. Autorizada por la persona tras `revision-previa-e7.md` («Sí, intégralas»).
Rama: `fusion/integracion-e4-e6` (worktree `wt-integracion`), cortada de `fusion/e6-flujo` (`a2f1755ab`). Sin push; las ramas de origen y `main` no se tocaron.
ESTADO: integrada; verificación completa en curso (ver «Verificación»). Los cierres de E4b, E4c, E4d, E5 y E6 fueron **aprobados por la persona el 2026-12-19**, después de esta integración.

## Qué se fusionó y cómo
| Paso | Fusión (merge `--no-ff`) | Conflictos | Resolución |
| --- | --- | --- | --- |
| 1 | `fusion/e4b-codeintel` | ninguno | automática |
| 2 | `fusion/e4c-docs` | 8 | `lib/evol/providers.ts` compuesto a mano; catálogos i18n y copias `runtime/` por unión de claves; listas de `scripts/build-runtime-modules.mjs` y `scripts/verify-package-files.mjs` unidas sin duplicados; `runtime/` regenerado |
| 3 | `fusion/e5-engram` | 6 | solo catálogos y listas (misma técnica) |
| 4 | `fusion/e4d-skills` | 8 | `lib/evol/cli.ts` y `bin/gentle-shell.mjs` combinados a mano; inventario legal unido; catálogos y listas por unión |
| 5 | E6 (sin commit) | 6 | aplicado con `git apply --3way` sobre el árbol de trabajo, **sin commitear**; catálogos y listas por unión; sus 23 archivos nuevos copiados |

Técnica de los catálogos: unión de claves con tres vías (base, nuestra, suya). **Ninguna clave tuvo valores distintos en ambos lados**; el estilo de formato se conserva. `runtime/` se regenera con Node 24 (nunca 26: reescribe módulos ajenos); `--check` coincide (154 módulos).

## Decisiones de diseño tomadas en la integración (la persona puede revertirlas)
1. **Proveedores:** `lib/evol/providers.ts` reúne en un archivo los de E4c (`defaultProviders()`: documentos, secciones, seguridad) y los de E4b
   (`codeIntelPipelineProviders`, `codeIntelExportProviders`, exportados al lado). **Los de código siguen siendo opcionales**: una primera versión de la
   integración los metió en `defaultProviders()` y la suite lo rechazó, porque E4a/E4b/E4c fijan por contrato que sin ellos un QA estricto **bloquea**
   (`evol-coverage-risk` y la prueba de proveedores por defecto de E4c). Se revirtió. La extensión de E7 deberá pasarlos explícitamente.
2. **Despacho del CLI unificado.** `EVOL_SUBCOMMANDS` = `approve, next, interrogate, disciplines, backup-key, status, doctor, memoria, evol, skills, mejora, sprint`;
   `READ_COMMANDS` = `status, doctor, memoria` + los de la biblioteca; `memoria` (E5) y los comandos de biblioteca (E4d) conviven en el mismo `switch`.
3. **Claves de i18n de E4d (14) renombradas a snake_case** (`skills.f.danger.descarga-y-ejecuta.1` → `…descarga_y_ejecuta.1`, `skills.state.sin-auditar` → `…sin_auditar`, etc.).
   Las claves con guion rompían la prueba de identificadores neutrales de i18n (E3). Los valores persistentes (`no-auditada`, `sin-cambios`) **no cambian**:
   solo la clave del catálogo y los códigos de hallazgo de `analyze.ts`, nuevos en 0.1.0 y sin publicar.
4. **Red del lector de skills (E4d):** `lib/evol/skills/reader/runner.ts` (y su copia generada) usa `fetch` hacia el endpoint que la persona configura para la auditoría
   de skills. La prueba `network-policy` exige justificar todo archivo que abre conexiones; se añadió a `NETWORK_ALLOWLIST` («sin herramientas, sin redirecciones,
   falla cerrado»). **Es una apertura de red nueva. VALIDADA expresamente por la persona el 2026-12-19** (solo hacia el endpoint que ella configure); no se presenta como segura por defecto.

## Lo que NO se resolvió (queda abierto)
- **D12 a medias.** D12 dice que solo `approve` y `next` van como subcomandos superiores y el resto bajo `evol`. Hoy `status`, `doctor` y `memoria` siguen aceptándose también directos (herencia de E4a/E5), y `skills`, `mejora`, `sprint` funcionan directos y bajo `evol`. Alinear es una decisión de superficie del CLI (¿se mantienen alias directos por compatibilidad?). Pasa a E7.
- **E5 sin probar** la caída de Engram a mitad de sesión con `gentle-engram` real (solo con dobles). Pasa a E7/E11.
- **Tokens exactos con el tokenizador de Claude:** NO VERIFICADO (hay proxy NVIDIA, `docs/fusion/medidas/presupuesto-prompt.md`).
- **Prueba `asset-installation-runtime`:** falla por tiempo de espera en informes previos. Las fallas de lanzamiento de procesos (`gentle-shell-bin`, `gentle-shell-bundled`) bajo carga paralela pasaron 240 de 240 aisladas: dependen de la carga de la máquina.

## Verificación
| Comprobación | Resultado |
| --- | --- |
| `node scripts/build-runtime-modules.mjs --check` (Node 24.20.0) | coincide, 154 módulos |
| `pnpm typecheck` | solo el error previo de `tests/evol-theme.test.ts` (TS2339), anterior a esta integración |
| Primera suite completa sobre la integración | 12.559 pruebas, 12.442 pasan, 4 fallos reales de la integración (proveedores por defecto ×2, claves i18n de E4d, política de red); corregidos como en las decisiones 1, 3 y 4 |
| Pruebas afectadas tras las correcciones (i18n, red, cobertura, E4c, skills, pipeline) | 62 de 62 |
| Suite completa tras las correcciones (Node 24.20.0, `GENTLE_SHELL_TEST_CONCURRENCY=2`) | unit-tests: **12.559 pruebas, 12.446 pasan, 0 fallos, 113 omitidas por entorno**; provider-contract: pasa; runtime-harness: **fallaba** (la aserción del texto del núcleo en inglés recibía el núcleo en español por el locale `es_MX` de esta máquina) y se corrigió fijando `LC_ALL=en_US.UTF-8` en `tests/runtime-harness.mjs`; repetida sola: sale con 0. La suite completa se repitió entera después (ver la fila siguiente) |
| Suite completa final (3 etapas, Node 24.20.0) | unit-tests: 12.559 pruebas, 12.443 pasan, **3 fallos de carga** (`asset-installation-runtime` ETIMEDOUT, `background-jobs`, `gentle-agents-child-jobs`), 113 omitidas; provider-contract: pasa; runtime-harness: pasa. Los 3 archivos repetidos aislados y en serie: **28 de 28 pasan**. Ningún fallo atribuible a la integración. `asset-installation-runtime` ha fallado por tiempo de espera en cuatro corridas: se trata como defecto de la prueba (a E11), no como «ajeno» |

## Reversión
`git worktree remove ../wt-integracion` y `git branch -D fusion/integracion-e4-e6` descartan la integración; las ramas de origen no cambian. El árbol original de E6 (`evol-driven/`, rama `fusion/e6-flujo`) conserva intactos sus cambios sin commit.
