# E10 — Setup, doctor y compatibilidad: informe

Fecha: 2026-12-19 · Rama: `fusion/e10-setup` (sobre `fusion/e9-skills`, sin push, sin commit) · Requisitos: R12, R13, R21, R22 · Decisiones: D12, D16, D18, D20, D8, D53, D54
Plan por tramos y detalle de cada uno: `e10-plan.md`.

```text
ETAPA: E10 — Setup, doctor y compatibilidad
ESTADO: Cerrada (aprobada por la persona el 2026-12-20)
OBJETIVO: doctor completo y de solo lectura, setup sin gentle-ai (T20b), proyecto evol 0.5 retomado, respaldo y recuperación comprobados.
```

## Qué se entrega
| Pieza | Archivos | Qué hace |
| --- | --- | --- |
| Doctor (T2) | `lib/evol/doctor.ts`, `tests/evol-doctor.test.ts` | Node, Pi, modo protegido, Engram (solo loopback), proveedor, Git, proyecto, agentes, clave/gate sin exponer secretos, herramientas, revisión nativa, compatibilidad; `--json` estable; prueba de cero escrituras |
| Setup (T3) | `lib/evol/setup.ts`, `bin/gentle-shell.mjs`, `tests/evol-setup.test.ts` | Plan, consentimiento, `pi install` de versiones fijadas, registro `evol-driven-setup.log.jsonl`, progreso, idempotencia, recuperación; sin `gentle-ai` |
| Pruebas heredadas migradas (T3) | `tests/gentle-shell-bin|bundled|launcher-auto-provision|standalone-config-home` | Retiradas las específicas de gentle-ai; adaptadas las de mecánica; 5 pruebas nuevas con el ejecutable real |
| Compatibilidad 0.5 (T4) | `tests/evol-compat-v050.test.ts` | Proyecto 0.5 completo con el gate-log real de evol 0.5.0 (S8) |
| Respaldo y recuperación (T5) | `lib/evol/backup.ts`, `lib/evol/journal.ts`, `tests/evol-recovery.test.ts` | `restore-key`; `backup-key` ya no inventa claves; diario tolerante a líneas dañadas |

## Criterios «Terminado» del plan frente a la evidencia
| Criterio | Evidencia | Estado |
| --- | --- | --- |
| Doctor sin escrituras comprobado | Hash de proyecto, controlador, carpeta de claves 0.5 y home antes/después idénticos; el informe nunca contiene la clave | Cumple |
| Setup repetible | Segunda ejecución sin cambios ni crecimiento del registro (`evol-setup`, `gentle-shell-bin`) | Cumple (con Pi simulado) |
| Recuperación de fallos de instalación (T23) | Fallo de un paquete obligatorio conserva el progreso; la siguiente ejecución lo completa; éxito verificado releyendo `settings.json` | Cumple (con Pi simulado) |
| T20b: setup sin `gentle-ai` | Prueba del ejecutable real sin binario ni pin; el registro no menciona gentle-ai | Cumple |
| Fixture evol 0.5 retomada | Estado, ciclos, alias `ODD_API/ODD_OBS`, `memory.wing`, journal y checkpoint leídos sin escribir; gate original verifica y la siguiente aprobación encadena con las 4 líneas intactas | Cumple (formatos reconstruidos a mano salvo el gate-log) |
| Respaldo y recuperación comprobados | `backup-key` → clave perdida → `restore-key` → gate verifica; rechazos por terminal, frase, proyecto, formato y clave presente | Cumple para clave, diario y setup; `state.json` y configuración se apoyan en git (no hay comando) |

## Defectos encontrados y corregidos en el camino
1. `backup-key` creaba una clave nueva si faltaba (tapaba la pérdida y no respaldaba nada).
2. Una línea a medio escribir hacía que el diario completo fuera ilegible.
3. Los mensajes de clave ausente mandaban a `backup-key` para restaurar.
4. La lectura de solo lectura del gate (doctor, estado) **copiaba** la clave 0.5 y creaba carpetas del controlador; ahora no escribe.

## Suite
Árbol final: 12.648 pruebas, 12.528 pasan, 113 omitidas, **7 fallos** (ver abajo); `provider-contract` y `runtime-harness` en verde. Los 7 pasan al repetirlos aislados (7/7): `asset-installation-runtime`, `gentle-agents` (2), `delivery-conflict-markers`, `gentle-ai-installer` (3, publicación en Windows simulada). Salieron con tiempos de 15–24 s en pruebas que duran <1 s, es decir, bajo carga de la máquina; ninguno toca setup, doctor, backup ni journal. Antes de T4/T5, una corrida distinta dio 1 fallo (`design-canvas-parts`, también inestable bajo carga). Se suman a la lista de inestabilidad para E11. `check:runtime-modules` (166), `verify-package-files` y `typecheck` (solo el error previo de `evol-theme`) en verde.

## Decisiones aplicadas (revertibles)
1. Se mantiene el home aislado y `--link/--home`; `setup`, `--check`, dry-run y el Engram empaquetado se rehacen sin gentle-ai. Se retiran `home import-pi`, `upgrade`, `desktop`, `tower`, `self-uninstall` y el instalador web (limpieza física en E11).
2. `gentle-engram` obligatorio; los demás paquetes opcionales con consentimiento individual; semgrep ofrecido solo en terminal, gitleaks solo descrito.
3. Paquetes fijados: `gentle-engram@0.8.0`, `pi-web-access@0.49.0`, `pi-btw@0.11.0`, `pi-intercom@0.19.0`, `pi-lens@4.7.0` (MIT verificada con `npm view`); `rpiv-ask-user-question` no se ofrece.
4. La clave 0.5 se adopta (copia 0600) solo en una escritura del controlador; doctor y estado la leen donde está.

## Límites y pendientes (NO VERIFICADO)
- Setup real con Pi y `npm` reales: solo probado con Pi simulado. Integridad de los paquetes no verificada al instalar; `semgrep` vía `uv` sin hash propio.
- `doctor` no detecta `gentle-engram` desde la CLI; Engram real y compensación de efectos externos: E11.
- El «pin» de gentle-ai sigue como sello de versión de aprovisionamiento hasta E11; quedan restos de código gentle-ai fuera del flujo de setup.
- Pi exacto (D44) todavía sin fijar en el repositorio.
- `state.json` y la configuración no tienen comando de restauración propio: dependen de git o de una copia tuya.
- Inestabilidad bajo carga de 8 pruebas ajenas (arriba), a tratar en E11.

APROBACIÓN HUMANA: CONCEDIDA (2026-12-20). Suite completa: 12.648 pruebas, 12.528 pasan, 7 inestables bajo carga que pasan aisladas; provider-contract y runtime-harness en verde.
