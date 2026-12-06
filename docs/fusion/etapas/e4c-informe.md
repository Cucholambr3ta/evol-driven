# E4c — Documentación, diagramas, informes y seguridad: informe

Fecha: 2026-12-06 · Rama: `fusion/e4c-docs`

```text
ETAPA: E4c — Documentación verificable, 14 diagramas UML, informes DOCX/PDF/MD, herramientas de seguridad y límites
ESTADO: Implementada; verificación INCOMPLETA (ver PRUEBAS); pendiente de aprobación humana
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
- Pruebas nuevas de E4c ejecutadas una a una: en verde (docs, security-docs, security 29, areas 16, diagrams 22, report 20, providers 10, limits 15, english 3).
- Sin Graphviz en esta máquina: diagramas e informe usan un sustituto de `dot` (solo coloca cajas); herramientas reales
  (trivy, checkov, syft, WordCraft, PdfCraft, VectorCraft…) NO probadas: esas pruebas quedan omitidas.
- **NO ejecutado/confirmado**: `pnpm test` completo, `check-types` (quedó en curso), `check:runtime-modules` y `verify-package-files` tras el último cambio.

## RIESGOS Y LIMITACIONES
- Las áreas activas (api, tls) siguen sin confirmación TTY (CLI en E7). Los comandos `comando` de verify siguen con shell, por diseño.
- E4b debe aportar `GraphProvider`, fuentes de conocimiento y cobertura (criterios CA-n salen en 0 hasta entonces); `isTestPath` duplicado en `test-path.ts`.
- `lib/evol/tools.ts` es compartido: E4d debe importarlo. Comandos CLI y herramientas Pi de docs/diagramas/informe/seguridad: E7.

## REVERSIÓN
Descartar la rama `fusion/e4c-docs`.

APROBACIÓN HUMANA: PENDIENTE
