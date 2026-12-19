# i18n — backlog de textos heredados (E3)

Fecha: 2026-12-05. Núcleo entregado en `lib/i18n/` (locale, `t()`, plurales, paridad, variantes, override de proyecto).

Reglas vigentes: todo texto visible nuevo pasa por `t()`; los identificadores persistentes (journal, estado, gate-log,
topics de Engram) usan claves o códigos, nunca texto traducido; una sola variante lingüística por recurso.

## Pendiente (no migrado en E3)
- Textos heredados en inglés del shell: launcher (`bin/gentle-shell.mjs`, `lib/gentle-shell-launcher.ts`), instalador,
  `/gentle:*`, widgets, extensiones. Migración gradual sin romper contratos de texto (OSC 7501, tests de mensajes).
- Prompts del orquestador: núcleo en español publicado en E6 (`assets/orchestrator.es.md`, solo modo orgánico; el modo de delegación total, los módulos diferidos y el texto espejado del proveedor siguen en inglés). Tokens por idioma: medición proxy con NVIDIA hecha; exacta con Claude, NO VERIFICADO.
- Skills y agentes bilingües: cableado de `selectVariants` a `resources_discover` (S3) llega con el registro único (E9) y
  los agentes (E8). Pendiente S3: recarga en caliente al cambiar de idioma y skills empaquetadas en el tarball.
- Locale por configuración (`evol.config.json`): se pasa como `configured`; el esquema typebox llega con E4a.
- Tokens por idioma (R14): medido como proxy con NVIDIA (`docs/fusion/scripts/medir-tokens.mjs`); pendiente el tokenizador de Claude.
- Prueba «sin texto fijo»: hoy vigila `console.*` en `lib/evol/` (aún inexistente); extender a `ctx.ui.*` y mensajes de
  herramientas Pi al portar E4a/E7.

## Cierre de E3
APROBACIÓN HUMANA: APROBADA por la persona el 2026-12-06. Los textos heredados pendientes de esta lista tienen dueño: orquestador (E6), skills y agentes bilingües (E9), instalador y setup (E10), launcher y resto (migración gradual).
