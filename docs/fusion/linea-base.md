# Línea base de E0 (2026-12-05)

Estado: **parcial** (E0.1–E0.4 hechos; E0.5–E0.12 pendientes). Todo lo aquí es observado; lo no medido
figura como NO VERIFICADO.

## SHA base
| Repositorio | Rama | SHA |
| --- | --- | --- |
| evol-driven (destino) | main → `integracion/fusion` | `a71b949fc1844793ef04aeebc738213918904c44` |
| evol-driven-system (origen) | main | `47a93c8225f22090f6ff26cde6dfbbf00b4d7af5` |
| evol-driven-system | tag `v0.5.0` | `32cf90f65122ae3f78dcba0e70d685a3065878fd` |

Integridad del origen: `git status` limpio antes y después; hash del árbol versionado
`7eb39ffe4b8b8ba9442322f5cbc359de8831b662` idéntico. Las suites del origen corrieron en un clon en el scratch.

## Entorno
Node v24.20.0 (SHA-256 del tarball verificado contra `SHASUMS256.txt`), pnpm 11.1.1, npm 11.19.0,
instalados en `~/.local/opt/evol-e0/`. Linux x86_64. `pnpm install --frozen-lockfile --ignore-scripts`
(8 s, 200 paquetes; un primer intento falló por DNS transitorio EAI_AGAIN y se repitió sin cambios).

## Resultados del destino
| Comando | Salida | Duración |
| --- | --- | --- |
| `pnpm typecheck` | 0 diagnósticos, sin regresiones | 31 s |
| `pnpm run check:runtime-modules` | OK (28 módulos generados) | 1 s |
| `pnpm test` | **FAIL**: unit-tests (4 fallos); provider-contract PASS; runtime-harness PASS | 342 s |

Los 4 fallos de unit-tests (`tests/theme-customization.test.ts` ×2, `tests/tower-pack.test.ts` ×2):
**causados por la ruta del workspace** (`evol driven/` contiene un espacio; el código la usa como URL
codificada `evol%20driven` → `ENOENT`). Evidencia: en una copia en ruta sin espacios los 7 casos pasan
(theme 5/5, tower-pack 2/2). Severidad: media (hallazgo RN13). No se oculta ni se salta ningún test.

## Resultados del origen (clon HEAD en scratch; `npm ci` 61 s, `npm run ci` 84 s)
`npm run ci` **falla**: 27 fallidos, 1363 pasados, 29 omitidos, de 1419 casos en 76 archivos
(7 archivos con fallos). Causas observadas:
- `syft` no instalado (20 casos; release/SBOM — fuera de alcance por D1).
- Graphviz (`dot`) ausente (diagramas, e2e) — herramienta opcional (D8).
- `npm install` dentro de e2e (red/entorno) y 2 aserciones de lint/estado por clasificar.
Faltan por clasificar con detalle los 3 últimos grupos (E0.3 sigue abierto en ese punto). Ejecuciones
reales: 1.419 casos, frente a 1.430 declarado en el checkpoint del origen y 1.038 llamadas estáticas
(discrepancia C4 medida).

## Inventario (script `docs/fusion/scripts/inventario.mjs`)
| | Origen | Destino |
| --- | --- | --- |
| Archivos TS/MJS | 146 (23.671 líneas) | 429 (151.341 líneas, incl. runtime/scripts/bin) |
| Archivos de prueba | 77 | 659 |
| Llamadas de prueba | 1.032 | 10.608 |
| Skills | 64 | 16 |
| Disciplinas | 35 | — |
La cifra de archivos/llamadas difiere de la estimación manual previa (85/1.038) por el patrón de
búsqueda; la del script es la reproducible.

## Spikes parciales (S10, S4)
- npm `evol-driven`: libre (404 en el registro).
- gentle-ai (binario de revisión): licencia **MIT**, release v5.1.0.
- `node:sqlite` y `fs.globSync`: funcionan en Node 24.20.0.

## Actualización: raíz renombrada (RN13 resuelto)
Por decisión de la persona, la raíz `evol driven/` pasó a **`evol-driven-integracion/`** (2026-12-05).
En la ruta nueva, `theme-customization` (5/5) y `tower-pack` (2/2) pasan, lo que confirma la causa.
Pendiente: repetir `pnpm test` completo en la ruta nueva para fijar la línea base definitiva.

## Línea base definitiva del destino (ruta `evol-driven-integracion/`)
`pnpm test`: **exit 0, 343 s**; unit-tests PASS, provider-contract PASS, runtime-harness PASS; 0 fallos.
Log: `inventarios/log-destino-pnpm-test-ruta-nueva.txt`. Con `typecheck` y `check:runtime-modules`
(ya verdes), la línea base del destino queda **verde**. RN13 cerrado.

## Clasificación de los 27 fallos del origen (npm run ci, HEAD, Node 24.20.0, npm 11.19)
| Archivo | Fallos | Causa observada | Tratamiento |
| --- | --- | --- | --- |
| `release.test.ts` | 4 | `syft` no instalado (firma/SBOM) | Fuera de alcance (D1: release propio) |
| `update.test.ts` | 12 | misma causa de entorno (SBOM/firma) | Fuera de alcance (D1: update propio) |
| `acceptance/aviso-version-nueva`, `procedencia-version` | 4 + 3 | cobertura de update/release | Fuera de alcance (D1) |
| `diagrams.test.ts` | 1 archivo | Graphviz `dot` ausente | Herramienta opcional (D8); ver tratamiento en E4c |
| `knowledge-search.test.ts` | 1 | Graphviz ausente al generar informe | Ídem |
| `e2e.test.ts` | 3 | `npm install` con npm 11.19: `EALLOWSCRIPTS` (`--allow-scripts` no permitido en instalaciones de proyecto) y `eslint` sin `@eslint/js` consecuente | Incompatibilidad con npm 11.19 de la plantilla/`evol new`; a resolver en E10 (compatibilidad) |

Ningún fallo es un defecto del código portable del núcleo (pipeline, gate, disciplinas); todos son de
entorno o de funciones excluidas. **No se corrigió ni se saltó nada.** Hay que repetir con Graphviz y
syft instalados si la persona lo autoriza (instalación opcional, D8).

## Sondas de aislamiento (S6/S7)
bubblewrap 0.13.1: 14/14 comprobaciones cumplen (clave invisible, gate-log y config inalterables,
`.pi/extensions` no escribible, hijos y pty fabricado sin acceso, sin TTY del anfitrión). Ver
`spikes/S6.md` y `spikes/S7.md` (anclaje pendiente de diseño en E0-S).
