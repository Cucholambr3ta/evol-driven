# Matriz de trazabilidad inicial (E0)

Generada por `scripts/trazabilidad.mjs`. Decisión → requisito → etapa → prueba crítica → evidencia.
La evidencia de ejecución (resultado de las pruebas) **no existe todavía**: se completa etapa a etapa.

## Requisitos
| Req | Etapas | Decisiones | Pruebas críticas | Evidencia principal (plan §22) |
|---|---|---|---|---|
| R1 | E1 | D6, D7, D19, D21 | — | Marca, paquete y bin |
| R2 | E1 | D6, D17, D37 | — | Marca, paquete y bin |
| R3 | E2 | D18 | — | Red, setup y revisión |
| R4 | E2 | D18, D37 | T20 | Red, setup y revisión |
| R5 | E4 | D1 | — | Mapa de pruebas y Gherkin |
| R6 | E0-S,E4a,E7 | D2, D12, D22, D42, D43 | T01, T02, T06, T10, T29 | Integridad y autorización |
| R7 | E5 | D0, D4, D11 | — | Journal y Engram |
| R8 | E6 | D3, D9, D10, D15 | T24 | Flujo y continuidad |
| R9 | E8 | D13, D43 | T14 | Generación y techos |
| R10 | E9 | D14, D27 | T11, T12 | Auditoría e integridad |
| R11 | E3,E9 | D5, D46 | T25 | Paridad lingüística |
| R12 | E7,E10 | D2, D12, D16, D51 | T21, T22 | CLI, setup y doctor |
| R13 | E4,E10 | D15, D20 | T10 | Fixtures 0.5 |
| R14 | E6 | D46, D50 | — | Presupuesto de prompt |
| R15 | Todas,E11 | D38, D39 | — | CI multiplataforma |
| R16 | E1,E9,E11 | D19 | — | Documentación y licencias |
| R17 | E0-S,E4a,E7 | D22, D23, D34, D38, D39, D40, D41 | T02, T03, T04, T30 | Frontera, recuperación y gate |
| R18 | E0-S,E4a,E7 | D23, D24, D25 | T04, T05, T06, T07, T08 | Frontera, recuperación y gate |
| R19 | E5,E10 | D11, D26, D51 | T15, T16, T17 | Memoria y privacidad |
| R20 | E5,E10 | D29, D41, D49 | T18 | Memoria y privacidad |
| R21 | E1,E2,E9,E11 | D7, D8, D28, D44 | T19 | SBOM e integridad |
| R22 | E4,E5,E10,E11 | D25, D32 | T09, T23 | Pruebas de restauración |
| R23 | E6,E7,E8,E9 | D35 | T13 | Evals y restricciones |
| R24 | Todas | D30, D31, D33, D45, D47 | — | Matriz completa |
| R25 | E6,E8,E11 | — | T27 | Presupuestos |
| R26 | E11 | D31, D44 | T26 | Tarball |
| R27 | Todas | D33, D48 | — | Registro de seguridad |
| R28 | E1,E11 | D17, D21, D36 | T28 | Bloqueo de publicación y auditoría |

## Casos críticos
| Caso | Requisitos | Etapa de implementación | Evidencia previa en E0 |
|---|---|---|---|
| T01 | R6 | E4a,E7 | — |
| T02 | R6,R17 | E0-S,E7 | S6 (sonda bwrap) |
| T03 | R17 | E0-S | S6 (sonda bwrap: clave invisible) |
| T04 | R17,R18 | E0-S,E4a | S6 (gate-log inalterable) |
| T05 | R18 | E4a | — |
| T06 | R6,R18 | E4a | S8 (truncamiento no detectado hoy) |
| T07 | R18 | E4a | S7 (anclaje) |
| T08 | R18 | E4a | — |
| T09 | R22 | E4a | S7 |
| T10 | R13,R6 | E4a,E10 | S8 (fixture v0.5.0) |
| T11 | R10 | E9 | — |
| T12 | R10 | E9 | — |
| T13 | R23 | E6-E9 | — |
| T14 | R9 | E8 | — |
| T15 | R19 | E5 | S1 (servidor caído → isError) |
| T16 | R19 | E5 | S1 (acuse real) |
| T17 | R19 | E5 | S9 (colisión y D51) |
| T18 | R20 | E5,E10 | — |
| T19 | R21 | E2,E11 | S10 |
| T20 | R4 | E2 | — |
| T20b | R4 | E10 | — (setup sin el binario `gentle-ai`; criterio traspasado desde E2) |
| T31 | R4, R17 | E4a | — (el binario de revisión nativa solo corre dentro del sandbox del controlador; sin sandbox, la revisión nativa queda desactivada; criterio traspasado desde E2) |
| T21 | R12 | E10 | — |
| T22 | R12 | E10 | — |
| T23 | R22 | E10 | — |
| T24 | R8 | E6,E11 | — |
| T25 | R11 | E3 | S3 |
| T26 | R26 | E11 | — |
| T27 | R25 | E8,E11 | — |
| T28 | R28 | E1,E11 | publish.yml presente (riesgo RN8) |
| T29 | R6 | E4a | D42 (override humano firmado) |
| T30 | R17 | E0-S,E7 | S6 |

## Comprobación
- Decisiones con requisito inexistente: ninguna
- Requisitos sin decisión asociada: R25
- Requisitos sin caso crítico: R1, R2, R3, R5, R7, R14, R15, R16, R24, R27 (esos requisitos se cubren con pruebas de etapa, no con casos críticos T01–T30; hay que definirlas en cada etapa)

## Ajustes de alcance de E4a (2026-12-06)
- `risk.ts` y `coverage.ts` pasan a **E4b**: necesitan el indexador de código (proveedores `changedSymbolsWithoutTests`, `criteriaCoverage`, `risk`, `coverage`).
- `checkpoint.ts` no se porta: el documento de trabajo único con Log y `activo.json` (D10) lo sustituye en la etapa del flujo fusionado.
- Los proveedores `documents`, `sections` y `securityScan` llegan en **E4c**; hasta entonces su ausencia es un hallazgo bloqueante, nunca un pase.
- Id `RDD` de disciplina (evol) y RDD como nombre interno del motor de revisión nativa (D37) conviven: son espacios distintos (disciplinas vs. motor); se desambigua en la etapa de flujo (D15).
- T31 (revisión solo dentro del sandbox) y T30 (fallo cerrado fuera de Linux) quedan cubiertas en E4a por `tests/evol-cli.test.ts`; la integración del binario de revisión con el sandbox del controlador se cablea en E7.

## Ajustes de alcance de E4b (2026-12-06)
- **GitNexus no existe** (D1): solo el proveedor nativo; `codeIntel: "gitnexus"` en la configuración se rechaza con un error (`config.gitnexus_unsupported`, E4a). La interfaz `CodeIntelProvider` conserva solo las consultas de lectura (`findSymbol`, `impact`, `trace`); desaparece `available()` (no hay otro proveedor al que preguntar).
- **Conocimiento sin piloto** (D1): `src/knowledge/engine.ts` (docs-mcp-server, Ollama, vectores) no se porta. La búsqueda es **léxica** (SQLite FTS5, BM25) sobre lo que pasó la revisión; se declara como límite: no hay búsqueda semántica en 0.1.0.
- La revisión de capturas (`reviewCapture`) necesita el escaneo de secretos (gitleaks, E4c) y el detector de instrucciones (E4d): el gate define la interfaz `ReviewScanners` y **se niega a revisar sin ellos**; E4c/E4d los cablean.
- Los comandos `evol knowledge …` (CLI) llegan con la extensión y el CLI (E7); aquí se portan como funciones de biblioteca (`lib/evol/knowledge/sources.ts`). Aceptar un documento rechazado y retirar una fuente son actos de persona: las herramientas del agente no los alcanzan.
- `package-lock.json` como fuente de versiones (`lockedVersion`) se conserva tal cual; leer `pnpm-lock.yaml` queda como mejora.
