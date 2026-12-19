# E4d — Skills y mejora: informe

Fecha: 2026-12-06 · Rama: `fusion/e4d-skills` (cortada de `fusion/e4a-core`) · Requisitos: R7 (skills), D14, D27, D8, D5

```text
ETAPA: E4d — Skills y mejora
ESTADO: Implementada y verificada; cierre aprobado (2026-12-19)
OBJETIVO: Portar la maquinaria (no el contenido) de skills, mejora, sprints y catálogo de setup: registro único,
  auditoría de skills externas, aprobación por hash de contenido y capacidades (D27), instalación y variantes es/en.
REQUISITOS: D14 (registro único, auditoría, i18n), D27, D8 (herramientas opcionales), D5 (i18n), D7 (zod→typebox)
```

## ARCHIVOS MODIFICADOS
- **Skills** `lib/evol/skills/`: `model` (unidad con variantes `es/` `en/`, huella sobre todos los archivos),
  `inventory`, `analyze` (reglas estáticas, inferencia de capacidades), `check`, `report`, `store` (manifiesto +
  registro de aprobaciones append-only), `snapshot` (cuarentena 0444), `library`, `remote` (https + commit de 40 hex),
  `archive`/`zip`, `tools` (gitleaks, semgrep, auditoría de dependencias), `optional-tools`, `audit`, `approve`,
  `reader/*` (segunda pasada con lector local de API compatible con OpenAI, solo loopback, sin herramientas),
  `registry` (`resolveApprovedSkills`), `install`, `cli`.
- **Otros**: `lib/evol/improve.ts` (buzón append-only), `sprints.ts`, `setup-catalog.ts` (solo datos),
  `cli-library.ts` (`skills`, `mejora`, `sprint`); `lib/evol/cli.ts` los despacha.
- **Ejecutable**: `bin/gentle-shell.mjs` (`skills`, `mejora`, `sprint`, `evol` como subcomandos).
- **Datos**: `rules/semgrep/*` (copiadas del origen), catálogos i18n (306 claves es/en en paridad).
- **Empaquetado**: `scripts/build-runtime-modules.mjs`, `scripts/verify-package-files.mjs`, `package.json` (`rules/`),
  `runtime/evol/**`, `THIRD_PARTY_NOTICES.md`, `docs/fusion/legal/inventario-legal.json`. **Sin dependencias nuevas.**
- **Pruebas**: `evol-skills-approval`, `evol-skills-audit`, `evol-improve-sprints-setup`, `evol-skills-cli-bin`,
  fixtures `tests/fixtures/evol-skills.ts`.

## DECISIONES APLICADAS
D5, D7, D8, D14, D22, D27, D41. Aprobar y revocar skills son actos humanos: exigen terminal real
(`NotInteractiveError`, salida 3), escribir el nombre de la skill y, con avisos, una frase de aceptación. No existe
`--yes`. La huella se vuelve a comprobar tras las confirmaciones (TOCTOU). El agente no aprueba skills.

## PRUEBAS EJECUTADAS
- Nuevas: 12 (aprobación) + 9 (auditoría) + 3 (mejora/sprints/setup) + 1 (ejecutable) = 25, 0 fallos.
- `check-types`: 0 diagnósticos, sin regresiones. `check:runtime-modules`: 91 módulos coinciden.
- `verify-package-files`: pasa (373 archivos).
- `pnpm test` completa: todo verde salvo 2 fallos ajenos a E4d: `background-jobs` (intermitente por carga; pasa 14/14 aislada) y `asset-installation-runtime` (agota el tiempo del SDK; falla igual en el worktree de E4c, sin cambios de E4d; entorno).

## EVIDENCIAS
| Caso | Evidencia |
|---|---|
| Skill modificada tras aprobarse pierde la aprobación (no carga, no se instala) | `evol-skills-approval` |
| Cambiar una variante invalida la unidad entera | `evol-skills-approval` |
| Sin terminal no se aprueba (código 3, nada registrado), ni en el ejecutable real | `evol-skills-approval`, `evol-skills-cli-bin` |
| Cambio durante la confirmación → rechazo (TOCTOU) | `evol-skills-approval` |
| Manifiesto o línea de aprobación falsificados no otorgan nada | `evol-skills-approval` |
| Lector sin autotest superado no puede aprobar; sin herramientas obligatorias → «no auditada» | `evol-skills-approval` |
| Lo que carga Pi es la copia auditada de solo lectura | `evol-skills-approval` |
| Inyección y comandos peligrosos bloquean; zip inseguro; remoto solo con https + commit | `evol-skills-audit` |

## RIESGOS Y LIMITACIONES
- Excluido por alcance: lector tipo «cli» (se rechaza con `skills.reader.cli_unsupported`), destinos de instalación en
  otros IDE, firma/release (D1).
- `OptionalToolsProvider` por defecto no ejecuta nada: las herramientas recomendadas se cablean en E4c.
- `sprints.ts` lleva un lector local mínimo duplicado con el de E4c; unificar al fusionar.
- El prompt del lector (dirigido al modelo) y los mensajes de las reglas semgrep están solo en español.
- Superficie CLI (`evol skills …` y `skills …` directo) pendiente de alinear con D12.
- Unidad bilingüe `es/` + `en/`; la fusión del cargador con `extensions/skill-registry.ts` queda para E9.
- Otros procesos del mismo usuario quedan fuera del modelo (D41). Manifiesto (describe) y aprobaciones (autorizan)
  están separados a propósito: solo el segundo vive en el directorio del controlador.

## BLOQUEOS
Ninguno.

## REVERSIÓN
Revertir los commits de `fusion/e4d-skills`; no toca el origen ni el estado de proyectos.

## PRÓXIMO PASO
Cierre humano de E4d; E4c cablea las herramientas opcionales; E9 unifica el cargador con `skill-registry`.

APROBACIÓN HUMANA: CONCEDIDA el 2026-12-19 (cierre aprobado sobre la integración `fusion/integracion-e4-e6`).
