# ET — Tower Nexus: informe de etapa

Rama `fusion/et-tower-nexus` (sobre `fusion/e11-integracion`, sin push). Autorizada el 2026-12-20. Detalle por tramo en `et-plan.md`.
**APROBACIÓN HUMANA: CONCEDIDA el 2026-12-20** (cierre de ET; sin commit ni push).

## Qué se entrega
- `web/tower` nuevo (Vite + TypeScript, sin PixiJS ni marca Gentle): piso interior de Nexus con 7 salas, personas por fase/rol, datos reales por SSE, selección por `sessionId`.
- Funciones del Tower original recuperadas: conversación, artefactos y diagramas, biblioteca Engram (solo lectura), alta de piso, consumo, permisos, revisión nativa, detener ayudante, recorrido guiado, atajos.
- es/en con paridad comprobada; tema claro/oscuro; CSP estricta (sin inline); sin peticiones externas.
- Servidor y contrato intactos (acciones cerradas; nada aprueba ni avanza fase). `/gentle:tower` → `/evol-tower`.
- Paquete: `web/tower/dist` (3,9 MB, 92 archivos; 3,5 MB son los trozos de Mermaid) con fuentes y sus licencias, logotipo y capas de Nexus; `verify-package-files --with-built-web` exige ahora esos archivos y comprueba con `npm pack` que viajan. Avisos de licencias en `THIRD_PARTY_NOTICES.md` (OFL 1.1 de Manrope y Atkinson, obra propia, mermaid MIT).

## Trazabilidad
| Criterio | Evidencia |
| --- | --- |
| Sin marca Gentle ni Pixi en la vista | `tests/tower-web.test.ts` (recorre `web/tower`); inspección del tarball (0 coincidencias en `web/tower`) |
| es/en | paridad de claves en `tower-web`; verificación en ambos idiomas (ET5) |
| Contrato del servidor sin cambios | `tower-server`, `tower-actions`, `tower-snapshot`, `tower-web-echo`… verdes; único cambio: `.ttf`/`.txt` servidos |
| Accesibilidad, claro/oscuro, móvil/escritorio | `scripts/verify-tower-web.mjs`, informe `docs/fusion/evidencias/et5-tower-web.json` (axe 0 en 24 estados) |
| Empaquetado | `tower-pack`, `built-web-guard`, `verify-package-files`; tarball de `npm pack --ignore-scripts` revisado (92 archivos de `web/tower`, fuentes y licencias presentes) |

## Suite completa
`pnpm test` (concurrencia 2): 12.656 pruebas, 12.542 pasan, 111 omitidas, **3 fallos**, los tres heredados del pin de Pi 1.8.0 (D44, E11 T2) que esperaban el rango abierto `>=1.2.0` en las devDependencies; actualizados a `1.8.0` (`package-manifest` ×2, `gentle-shell-launcher` ×1) y verdes aislados (302 pruebas de esos dos archivos). No se repitió la suite entera tras ese ajuste.

## Límites declarados (NO verificado o no hecho)
- **Fachada de varios pisos** de Nexus no portada (los pisos se eligen con una barra); recorrido fachada → piso → sala → fachada incompleto. Tampoco: Buddy caminando, animación de puerta, variante Atrium, vista plano.
- **Servicios reales:** conversación con un agente, biblioteca con un Engram real, alta de piso real y detener ayudante real no se probaron (solo servidor real con sesiones ficticias).
- **Actos tuyos:** lector de pantalla manual y auditoría independiente.
- Mermaid emite avisos de CSP de sus elementos temporales (el diagrama se dibuja bien); no se abrió `unsafe-inline`. Diagramas no auditados con axe.
- Peso: Mermaid añade 3,5 MB al paquete (decisión 4); una carga diferida por diagrama ya está aplicada, pero el paquete lo incluye entero.
- La verificación con navegador necesita `node` ≥ 26 (con 24.20.0 `playwright-core` se cuelga aquí; causa sin investigar).
- Nombres internos que quedan para el renombrado gradual: `GENTLE_TOWER_HOME`, `~/.gentle-shell/tower`, `extensions/gentle-tower.ts`.
