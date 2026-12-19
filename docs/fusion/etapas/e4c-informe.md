# E4c — Documentación, diagramas, informes y seguridad: informe

Fecha: 2026-12-06 · Rama: `fusion/e4c-docs`

```text
ETAPA: E4c — Documentación verificable, 14 diagramas UML, informes DOCX/PDF/MD, herramientas de seguridad y límites
ESTADO: Implementada y verificada (con las salvedades de PRUEBAS); cierre aprobado (2026-12-19)
REQUISITOS: D5 (i18n es/en), D7 (typebox), D8 (herramientas opcionales)
```

## ARCHIVOS MODIFICADOS
- `lib/evol/docs/`, `diagrams/`, `report/`, `security/`; `files.ts`, `process.ts`, `tools.ts`, `providers.ts`, `test-path.ts`.
- `lib/evol/verify.ts`, `pipeline.ts` (proveedores por defecto), `i18n.ts`; catálogos es/en (paridad), `runtime/**` regenerado.
- `scripts/build-runtime-modules.mjs`, `scripts/verify-package-files.mjs` (cambios aditivos).
- Pruebas `tests/evol-*.test.ts` (docs ×6, security-docs ×5, security, security-areas, diagrams, report, providers, limits, english).

## DECISIONES APLICADAS
D8: herramientas detectadas en runtime (`EVOL_DRIVEN_TOOL_<NOMBRE>`, vacío = no instalada), mensaje claro si faltan.
Procesos externos: sin shell, plazo, tope de salida, entorno mínimo. Archivos generados: dentro del proyecto, sin enlaces
simbólicos, tope de tamaño, escritura atómica. `projectFiles` ya no sigue enlaces.

## PRUEBAS EJECUTADAS
- `pnpm test` completo: **12.394 pruebas, 12.281 pasan, 0 fallos, 113 omitidas** (omitidas por entorno: sin Graphviz real,
  trivy, checkov, syft, WordCraft, PdfCraft, VectorCraft, etc.). Nota: una segunda edición menor (claves `security.required.*`)
  se aplicó mientras corría esa ejecución; después se repitieron `i18n` (13/13), `evol-security` (29/29) y
  `evol-security-areas` (16/16) en verde.
- `node scripts/check-types.mjs`: 0 diagnósticos, sin regresiones (corregidos los 15 de las pruebas: `it.each` con filas escalares).
- `check:runtime-modules`: 95 módulos coinciden. `verify-package-files`: pasa (373 archivos).
- Diagramas e informe usan un sustituto de `dot` (solo coloca cajas) porque Graphviz no está instalado aquí; las herramientas reales NO se probaron.
- Correcciones surgidas de la suite: claves i18n con guion (`report.approval.*`, `security.use.*`, `security.required.*`) renombradas a snake_case.

## RIESGOS Y LIMITACIONES
- Las áreas activas (api, tls) siguen sin confirmación TTY (CLI en E7). Los comandos `comando` de verify siguen con shell, por diseño.
- E4b debe aportar `GraphProvider`, fuentes de conocimiento y cobertura (criterios CA-n salen en 0 hasta entonces); `isTestPath` duplicado en `test-path.ts`.
- `lib/evol/tools.ts` es compartido: E4d debe importarlo. Comandos CLI y herramientas Pi de docs/diagramas/informe/seguridad: E7.

## REVERSIÓN
Descartar la rama `fusion/e4c-docs`.

APROBACIÓN HUMANA: CONCEDIDA el 2026-12-19 (cierre aprobado sobre la integración `fusion/integracion-e4-e6`).
