# E4a — Núcleo, estado, gate y seguridad: informe

Fecha: 2026-12-06 · Rama: `fusion/e4a-core` · Requisitos: R6, R17, R18, R22 (parcial), R11

```text
ETAPA: E4a — Core, estado, gate y seguridad
ESTADO: Implementada y verificada; cierre aprobado (2026-12-06, ver CLAUDE.md §10)
OBJETIVO: Portar el núcleo de evol (pipeline, gate, disciplinas, verificación…) a lib/evol con el controlador
  confiable y las protecciones de E0-S, sin exponer un gate funcional sin sus controles.
REQUISITOS: R6, R17, R18, R11 (i18n del núcleo), D20 (compatibilidad 0.5)
```

## ARCHIVOS MODIFICADOS
- **Núcleo** `lib/evol/`: errors, i18n, hash, phases, paths, journal, state, gate, controller, roles, disciplines,
  config, verify, pipeline, interrogation, profiles, stacks, suggest, status, orchestration, lessons, adopt, export,
  disciplines-change, events.
- **Frontera y actos humanos** `lib/evol/`: `protected.ts` (bwrap, fallo cerrado), `backup.ts` (D53), `cli.ts`
  (`approve`, `next`, `interrogate`, `disciplines`, `backup-key`, `status`, `doctor`).
- **Datos**: `disciplines/*.json` (35); catálogos `lib/i18n/catalogs/{es,en}.json` ampliados.
- **Ejecutable**: `bin/gentle-shell.mjs` despacha esos subcomandos a `runtime/evol/cli.mjs` antes de abrir el agente.
- **Empaquetado**: `scripts/build-runtime-modules.mjs` (subcarpetas `evol/` e `i18n/` y catálogos),
  `scripts/verify-package-files.mjs` (reconciliación recursiva), `package.json` (`disciplines/`, `yaml` 2.9.0 exacto),
  `THIRD_PARTY_NOTICES.md` y `docs/fusion/legal/inventario-legal.json` (yaml, ISC), `runtime/evol/*`, `runtime/i18n/*`.
- **Pruebas**: `evol-gate-controller`, `evol-config-disciplines`, `evol-pipeline`, `evol-core-views`, `evol-cli`,
  `evol-cli-bin`; `package-manifest` ajustada (las disciplinas SDD/ESDD/OBSDD son datos del producto, no el flujo retirado).
- **Docs**: `docs/fusion/trazabilidad.md` (ajustes de alcance), `CLAUDE.md` §10.

## DECISIONES APLICADAS
D7 (zod→typebox, yaml), D12, D20, D22–D25, D38–D43, D51–D54. Aprobar y avanzar solo por subcomando humano con
terminal real y escribiendo el nombre de la fase; no existe `--yes`.

## PRUEBAS EJECUTADAS
- `pnpm test` (3 etapas): **12.090 pruebas, 0 fallos** (omitidas por entorno el resto).
- `pnpm typecheck` (`check-types`): 0 diagnósticos. `check:runtime-modules`: 61 módulos coinciden.
- `verify-package-files`: pasa (339 archivos); el tarball incluye `disciplines/`, `runtime/evol/cli.mjs` y catálogos.

## EVIDENCIAS (criterios críticos)
| Caso | Evidencia |
|---|---|
| T04/T06/T07 truncamiento, rollback, ancla | `evol-gate-controller.test.ts` |
| T05 lo que se ve es lo que se firma | idem (copia del controlador) |
| T08 concurrencia real | idem (procesos `spawn`) |
| T09 recuperación tras caída | idem (`crashAfter`) |
| T29/D42 plan sin interrogar → BLOQUEO salvo override firmado | `evol-pipeline.test.ts` |
| D43 config en el hash; desactivar = acto humano firmado | `evol-config-disciplines.test.ts`, `evol-cli.test.ts` |
| `state.json` alterado no avanza | `evol-pipeline.test.ts` |
| Sin terminal: approve/next/interrogate/backup-key salen con código 3 | `evol-cli-bin.test.ts` (ejecutable real) |
| T30 macOS/Windows fallo cerrado; D54 sin userns | `evol-cli.test.ts` |
| T31 binario de revisión solo dentro del sandbox | `evol-cli.test.ts` (`reviewBinaryMayRun`) |
| Sandbox real: clave invisible, config de solo lectura | `evol-cli.test.ts` (bwrap real; se omite si no hay bwrap) |
| D53 copia cifrada de la clave, 0600, sin sobrescribir | `evol-cli.test.ts` |

## RIESGOS Y LIMITACIONES
- La terminal real no es frontera por sí sola (se puede fabricar un pty): la frontera es el sandbox del SO (D40).
  El **lanzador** que arranca el agente dentro del sandbox y el cableado del binario de revisión llegan en E7; en E4a
  existen y están probados el perfil bwrap y la negativa fuera de Linux.
- Red compartida con el anfitrión (D52, riesgo P1 abierto). Otros procesos del mismo usuario: fuera del modelo (D41).
- Los proveedores `documents`, `sections` y `securityScan` (E4c) y `changedSymbolsWithoutTests`, `criteriaCoverage`,
  `risk`, `coverage` (E4b) no existen aún: su ausencia es un hallazgo bloqueante, nunca un pase.
- `typebox` es peer: el ejecutable lo resuelve del `node_modules` del paquete instalado.

## ALCANCE AJUSTADO (trazado en `trazabilidad.md`)
`risk.ts` y `coverage.ts` → E4b; `checkpoint.ts` no se porta (D10, etapa de flujo); `memory/*` sustituido por Engram (E5).

## BLOQUEOS
Ninguno.

## REVERSIÓN
Descartar la rama `fusion/e4a-core`; los cambios son aditivos (`lib/evol`, `runtime/evol`, `runtime/i18n`, `disciplines`)
más el despacho en `bin/` y los scripts de empaquetado.

## PRÓXIMO PASO
Tu aprobación de cierre de E4a; luego E4b, E4c y E4d (dependen solo de E4a).

APROBACIÓN HUMANA: APROBADA por la persona el 2026-12-06
