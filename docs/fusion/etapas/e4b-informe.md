# E4b — Code intelligence y conocimiento: informe

Fecha: 2026-12-06 · Rama: `fusion/e4b-codeintel` · Requisitos: R6, R17 (parcial)

```text
ETAPA: E4b — Code intelligence y conocimiento
ESTADO: Implementada y verificada; cierre aprobado (2026-12-19)
OBJETIVO: Indexador nativo (ts-morph + node:sqlite), risk/coverage, conocimiento sin piloto, esquemas versionados, invalidación y pruebas de corrupción/concurrencia.
REQUISITOS: R6, R17
ARCHIVOS MODIFICADOS: lib/evol/{codeintel/*,knowledge/*,code-tools,coverage,risk,providers}.ts; runtime/evol/* (generado); catálogos es/en; scripts/build-runtime-modules.mjs; scripts/verify-package-files.mjs; package.json y pnpm-lock.yaml (ts-morph 28.0.0 exacto); THIRD_PARTY_NOTICES.md; docs/fusion/legal/inventario-legal.json; docs/fusion/trazabilidad.md; tests/evol-{codeintel,codeintel-resilience,codeintel-readonly,coverage-risk,knowledge,knowledge-index}.test.ts y tests/support/*
DECISIONES APLICADAS: D1, D7, D8, D12, D22
PRUEBAS EJECUTADAS: `pnpm test` (3 etapas): unit-tests 12.163 pruebas, 12.055 pasan, 107 omitidas por entorno, 1 fallo por ETIMEDOUT de un spawnSync bajo carga (`asset-installation-runtime`, ajeno a E4b; repetido solo: pasa); provider-contract y runtime-harness PASAN. `check-types`: 0 diagnósticos. `check:runtime-modules`: 80 módulos coinciden. `verify-package-files`: pasa (358 archivos).
EVIDENCIAS: corrupción/esquema/extractor → reconstrucción; caché alterada no engaña a los gates (fresh); 4 procesos concurrentes; herramientas de solo lectura sin tocar estado ni gate-log.
RIESGOS: sin búsqueda semántica (solo léxica); los gates reconstruyen el grafo (coste); ReviewScanners pendientes de E4c/E4d; ts-morph trae minimatch/BlueOak-1.0.0.
BLOQUEOS: ninguno. Instalación de ts-morph hecha desde el checkout principal (pnpm purgaba node_modules desde el worktree); sus package.json/lock se restauraron.
REVERSIÓN: descartar la rama; quitar ts-morph de package.json/lock.
PRÓXIMO PASO: correr `pnpm test` completo y typecheck; revisión humana.
APROBACIÓN HUMANA: CONCEDIDA el 2026-12-19 (cierre aprobado sobre la integración `fusion/integracion-e4-e6`).
```
