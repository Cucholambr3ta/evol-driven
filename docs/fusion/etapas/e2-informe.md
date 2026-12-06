# E2 — Infraestructura y revisión nativa: informe

Fecha: 2026-12-05 · Rama: `fusion/e2-infra` (sin commits) · Requisitos: R3, R4, R21

## Hecho
| Punto del plan | Resultado | Evidencia |
|---|---|---|
| Retirar telemetría y métricas | Eliminados `extensions/runtime-metrics.ts`, `lib/runtime-metrics*.ts`, `lib/telemetry-trigger.ts`, `contracts/telemetry`, `/gentle:telemetry`, la observación de métricas de hijos en `gentle-agents.ts` y el disparador de `gentle-ai.ts`. La observación local de uso por tarea se conserva (`collectResponseObservations: true`), sin enviar nada | `tests/network-policy.test.ts` (estática) |
| Retirar aviso de estrellas | Eliminados extensión, módulo, tests y doc | idem |
| Eliminar descarga oculta por `postinstall` | Sin `preinstall/install/postinstall/prepare`; `scripts/install-gentle-ai.mjs` solo lo invoca `evol-driven setup` | `package-manifest.test.ts`, `network-policy.test.ts` |
| Setup explícito | Un arranque normal ya no instala nada: imprime «ejecuta `evol-driven setup`». Instalar al arrancar exige `EVOL_DRIVEN_AUTO_SETUP=1` | `gentle-shell-launcher-auto-provision.test.ts` |
| Desactivar actualizaciones | `update` de Pi, `upgrade` y la comprobación al arrancar se rechazan salvo `EVOL_DRIVEN_ALLOW_UPDATES=1` (solo desarrollo) | `gentle-shell-bundled.test.ts` |
| Entorno mínimo para el binario | El binario `gentle-ai` recibe solo una lista permitida de variables (sin claves de proveedores, tokens ni `NODE_OPTIONS`) | `network-policy.test.ts` |
| Inspección estática de red | Solo los archivos de una lista justificada pueden abrir conexiones | idem |
| Pruebas dinámicas de tráfico | `--version`, `--help`, `setup --check`, un arranque normal: 0 conexiones externas (con prueba de control que sí detecta un intento) | idem |
| Setup en HOME temporal | Los casos de auto-provisión corren en HOME temporal | tests existentes |
| Descarga alterada rechazada | Heredado: SHA-256 fijado del instalador (`installer-downloads`, «a download that does not match the pinned SHA-256 installs nothing») | tests existentes |

Suite completa final (`pnpm test`, 3 etapas): 12.047 pruebas, 0 fallos; `typecheck` y `check:runtime-modules` limpios.

## Cierre de lo que quedaba (misma fecha)
| Punto | Resultado | Evidencia |
|---|---|---|
| RPC de escritorio de telemetría | Eliminados `get_telemetry`, `set_telemetry`, `telemetry_changed`, los tres módulos `lib/desktop-*telemetry*`, `/gentle:telemetry` en el catálogo y su prueba; documentación del RPC depurada | `desktop-rpc*.test.ts`, `command-palette.test.ts` |
| Hooks de observación sin uso | Eliminados `prepareResponseObservations`, `canCollectResponseObservations` y su maquinaria de concesión en `lib/agents-runner.ts`, con sus pruebas; queda solo el buffer local opt-in | `agents-runner.test.ts` |
| Restos de telemetría en harness, docs y pruebas | Costuras `telemetryStateDirectory`, `resolveTelemetryTriggerBinary` y `telemetryTriggerSpawn` retiradas | suite completa |
| Confirmación de descargas | El binario `gentle-ai` solo se descarga tras un sí explícito: pregunta `[y/N]` en terminal (fuente, versión, licencia, SHA fijado) o `EVOL_DRIVEN_ACCEPT_DOWNLOADS=1` si no es interactivo; sin eso no descarga nada | `gentle-shell-bin.test.ts` |
| Licencias | gentle-ai, Engram y gentle-engram: **MIT**, verificadas el 2026-12-05; registradas en `THIRD_PARTY_NOTICES.md` | — |
| Procedencia e integridad | SHA-256 fijado del archivo y del binario, `checksums.txt` firmado con minisign, rechazo de descarga alterada (heredado, con pruebas) | `gentle-ai-installer.test.ts` |

## Criterios traspasados con dueño y prueba (no son deuda sin dueño)
Dos puntos del plan no pueden cerrarse en E2 sin duplicar o adelantar trabajo de otra etapa; quedan como criterios de aceptación trazados:
1. **Setup sin el binario `gentle-ai`** (el aprovisionamiento actual ejecuta `gentle-ai install --agent pi`): se rehace con el setup/doctor unificados (D16, D18). Criterio **T20b** en E10.
2. **Binario de revisión con capacidades restringidas** (sistema de archivos y red): debe correr dentro del sandbox del controlador (D40; la red se comparte por D52). Construir otro sandbox aquí sería una segunda implementación del mismo concepto. Criterio **T31** en E4a: sin sandbox efectivo, la revisión nativa queda desactivada (regla de §E2 del plan). Mientras tanto, el binario ya corre con entorno mínimo y sin actualizaciones.
3. Actualizaciones: gobernadas por `EVOL_DRIVEN_ALLOW_UPDATES`; el canal propio llega al autorizar publicar (D21).
