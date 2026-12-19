# Revisión previa a E7: estado de E4b, E4c, E4d y E5

Fecha: 2026-12-19. Solo lectura: se inspeccionaron ramas, informes y fusiones de prueba con `git merge-tree` (no se tocó ninguna rama ni el árbol de trabajo).
Motivo: E7 (cableado de la extensión, el CLI y los comandos `/evol-*`) consume el código de estas cuatro etapas (CLAUDE.md, entrada del 2026-12-18).

## Hallazgo principal
Las cuatro etapas son ramas **hermanas**, cortadas de E4a (`ac7f3691e`), y **ninguna está fusionada** con las otras ni con `fusion/e6-flujo`
(que descansa sobre E4a y E1b). E7 no puede empezar sobre ninguna de ellas por separado. Antes hay que integrarlas en una rama común.
Además, **las cuatro siguen con «APROBACIÓN HUMANA: PENDIENTE»**: ninguna tiene cierre aprobado todavía.

## Estado por etapa
| Etapa | Rama (commit) | Alcance | Pruebas declaradas | Salvedades declaradas |
| --- | --- | --- | --- | --- |
| E4b | `fusion/e4b-codeintel` (`76267384d`) | Indexador nativo, riesgo, cobertura de criterios, conocimiento sin piloto. 60 archivos, +7.168 | 12.163; 12.055 pasan; 107 omitidas; 1 fallo ETIMEDOUT (`asset-installation-runtime`), ajeno | Cifras corregidas en el último commit |
| E4c | `fusion/e4c-docs` (`25d926a49`) | Documentación verificable, 14 diagramas, informes DOCX/PDF/MD, seguridad, límites de procesos. 100 archivos, +19.835 | 12.394; 12.281 pasan; 0 fallos; 113 omitidas (sin Graphviz real, etc.) | Herramientas externas opcionales (D8) |
| E4d | `fusion/e4d-skills` (`6d5dc9ca8`) | Maquinaria de skills y mejora, auditoría, aprobación. 82 archivos, +10.549 | 25 pruebas nuevas, 0 fallos; 2 fallos ajenos (`background-jobs` intermitente, `asset-installation-runtime`) | **Superficie CLI de skills pendiente de alinear con D12** |
| E5 | `fusion/e5-engram` (`cf590191e`) | Proyección del journal a Engram, espejo, reconciliación, redacción. 26 archivos, +1.574 | 12.107; 12.000 pasan; 0 fallos | **No verificado:** Engram caído a mitad de sesión con `gentle-engram` real (solo con dobles). Aislamiento de proyecto por nombre, no por permiso (D41) |

`asset-installation-runtime` falla por tiempo de espera en tres informes distintos, también en el árbol de E4c: es un problema de entorno de esa prueba, no de las etapas,
pero conviene tratarlo como defecto propio antes de E11, no seguir marcándolo «ajeno».

## Fusiones de prueba (sin escribir nada)
Contra `fusion/e6-flujo`: E4b, E4c y E5 fusionan **sin conflictos**; E4d tiene **1** (`docs/fusion/legal/inventario-legal.json`).
Entre hermanas:
| Par | Conflictos | Archivos |
| --- | --- | --- |
| E4b × E4c | 8 | `lib/evol/providers.ts` (add/add, **real**), `runtime/evol/providers.mjs` (generado), catálogos i18n (lib y runtime) |
| E4b × E4d | 4 | solo catálogos i18n |
| E4b × E5 | 6 | solo catálogos i18n |
| E4c × E4d | 4 | solo catálogos i18n |
| E4c × E5 | 6 | solo catálogos i18n |
| E4d × E5 | 7 | `bin/gentle-shell.mjs` y `lib/evol/cli.ts` (**reales**: ambos amplían `EVOL_SUBCOMMANDS`, `READ_COMMANDS` y el despacho), catálogos i18n |

Clasificación:
- **Mecánicos:** los catálogos `lib/i18n/catalogs/*.json` (cada rama añade claves distintas; se unen y se comprueba paridad es/en) y su copia generada en `runtime/` (se regenera, no se resuelve a mano).
- **Reales, requieren decisión de diseño:** `lib/evol/providers.ts` (E4b exporta `codeIntelPipelineProviders`/`codeIntelExportProviders`; E4c define `defaultProviders()` con documentos, secciones y seguridad: hay que componerlos en un único conjunto de proveedores), y `lib/evol/cli.ts` + `bin/gentle-shell.mjs` (E4d y E5 deben compartir un despacho; aquí se aplica además D12: `approve`/`next` en la raíz, el resto también bajo `evol`).
- **Documental:** `inventario-legal.json` (E4d, se unen entradas de dependencias).

## Orden de integración recomendado
1. E4b → 2. E4c (componer `providers.ts`) → 3. E5 → 4. E4d (resolver `cli.ts`/ejecutable y alinear D12) → 5. E6.
Tras cada paso: regenerar `runtime/`, `check:runtime-modules`, `verify-package-files`, `typecheck` y suite con Node 24. E4a→E6 ya comparten base, así que E6 entra al final con pocos choques.

## Riesgos para E7 que esta revisión añade
- Sin integración previa, E7 se escribiría contra una API inexistente (los proveedores compuestos y el despacho de CLI no existen aún).
- E4d deja la superficie CLI de skills sin alinear con D12; E7 la hereda si no se corrige en la integración.
- E5 no probó la caída de Engram en mitad de sesión con el paquete real; E7 cablea la extensión sobre esa ruta.
- Cuatro cierres de etapa pendientes: la integración mezcla trabajo aún no aprobado.
- Prueba `asset-installation-runtime`: falla de forma recurrente por tiempo de espera.

## Qué decide la persona
1. Si cierra (o pide cambios en) E4b, E4c, E4d y E5, o autoriza integrarlas en una rama común sin cierre previo.
2. Autorización de la integración: rama nueva (propuesta: `fusion/integracion-e4-e6`), sin tocar las ramas de origen ni `main`, sin push.
3. Si E4d alinea D12 en la integración o se corrige antes en su propia rama.
