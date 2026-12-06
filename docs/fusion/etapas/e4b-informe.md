# E4b — Code intelligence y conocimiento: informe

Fecha: 2026-12-06 · Rama: `fusion/e4b-codeintel` · Requisitos: R6, R17 (parcial)

```text
ETAPA: E4b — Code intelligence y conocimiento
ESTADO: Implementada; suite completa NO confirmada en esta sesión (ver PRUEBAS)
OBJETIVO: Indexador nativo (ts-morph + node:sqlite), risk/coverage, conocimiento sin piloto, esquemas versionados, invalidación y pruebas de corrupción/concurrencia.
REQUISITOS: R6, R17
ARCHIVOS MODIFICADOS: lib/evol/{codeintel/*,knowledge/*,code-tools,coverage,risk,providers}.ts; runtime/evol/* (generado); catálogos es/en; scripts/build-runtime-modules.mjs; scripts/verify-package-files.mjs; package.json y pnpm-lock.yaml (ts-morph 28.0.0 exacto); THIRD_PARTY_NOTICES.md; docs/fusion/legal/inventario-legal.json; docs/fusion/trazabilidad.md; tests/evol-{codeintel,codeintel-resilience,codeintel-readonly,coverage-risk,knowledge,knowledge-index}.test.ts y tests/support/*
DECISIONES APLICADAS: D1, D7, D8, D12, D22
PRUEBAS EJECUTADAS: pruebas nuevas en verde individualmente; typecheck 0 diagnósticos (antes de los últimos cambios de code-tools; repetir); check:runtime-modules y verify-package-files OK. `pnpm test` completa: lanzada, resultado NO verificado (se editaron catálogos durante la corrida; repetir).
EVIDENCIAS: corrupción/esquema/extractor → reconstrucción; caché alterada no engaña a los gates (fresh); 4 procesos concurrentes; herramientas de solo lectura sin tocar estado ni gate-log.
RIESGOS: sin búsqueda semántica (solo léxica); los gates reconstruyen el grafo (coste); ReviewScanners pendientes de E4c/E4d; ts-morph trae minimatch/BlueOak-1.0.0.
BLOQUEOS: ninguno. Instalación de ts-morph hecha desde el checkout principal (pnpm purgaba node_modules desde el worktree); sus package.json/lock se restauraron.
REVERSIÓN: descartar la rama; quitar ts-morph de package.json/lock.
PRÓXIMO PASO: correr `pnpm test` completo y typecheck; revisión humana.
APROBACIÓN HUMANA: PENDIENTE
```
