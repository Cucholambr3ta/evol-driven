# Registro de cambios

Formato: [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Versionado: 0.1.0 sin publicar (D21); el paquete es
`private` hasta que la persona responsable lo autorice.

## [0.1.0] — sin publicar

Fork independiente de gentle-shell (MIT) que integra el framework *evol-driven-system* (D17). Detalle por etapa en
`docs/fusion/etapas/`.

### Añadido
- Pipeline `briefing → spec → plan → build → qa → retro` con gate de aprobación humana firmado (HMAC sobre el hash de los
  artefactos), controlador y modo protegido en Linux con sandbox; fallo cerrado en macOS y Windows (E4a, E0-S).
- Flujo fusionado con ODD: escalas encargo/feature/ciclo, documento de trabajo, estados y veredictos (E6).
- Extensión Pi con 15 herramientas de solo lectura y comandos `/evol-*`; subcomandos `evol-driven approve`, `next`, etc. (E7).
- Indexador de código, documentación de referencia, informes, diagramas, seguridad, mejora y sprints (E4b–E4d).
- Memoria en Engram con journal local como fuente de verdad (E5).
- 35 agentes por disciplina configurables (E8) y catálogo de 64 skills bilingüe (E9), aprobado de fábrica por un lock de contenido que viaja en el paquete (D56): una persona nueva no aprueba nada a mano; si edita una skill, vuelve al portón normal.
- `evol-driven init` para adoptar una carpeta como proyecto (configuración, estado en briefing, clave del gate y proyecto Engram).
- `setup` y `doctor` unificados, `backup-key`/`restore-key`, compatibilidad con proyectos evol 0.5 (E10).
- Producto bilingüe es/en con i18n (E3); marca Evol (E1) y Tower con diseño Nexus (ET).
- SBOM CycloneDX reproducible, `DEPENDENCIES.md` y avisos de terceros completos (E11).

### Cambiado
- Node ≥ 24; `zod` → `typebox`; Pi fijado a 1.8.0 (peers exactos, así `npm` instala esa versión); el ejecutable único es `evol-driven` (`bin/evol-driven.mjs`).

### Eliminado
- Instalador web y su empaquetado; adaptadores a otros IDE, GitNexus, MemPalace, servidor MCP `evol` y release/update
  firmado propio (D1, D7).
- `tests/` y `docs/` ya no van en el tarball (F6): de ~28 MB sin comprimir sobra casi todo; el paquete queda en 4,8 MB comprimidos. La documentación vive en el repositorio.

### Conocido / sin verificar
- Prueba extremo a extremo con Pi, npm y Engram reales y CI de tres sistemas: pendientes (T5, T6).
- Aprobación de las 64 skills, revisión humana de traducciones y auditoría independiente: actos de la persona.
