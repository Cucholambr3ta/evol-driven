# E9 — Skills unificadas: informe

Fecha: 2026-12-19 · Rama: `fusion/e9-skills` (sobre `fusion/e8-agentes`, sin push) · Requisitos: R10, R11, R16, R21, R23 · Decisiones: D14, D27, D8, D5, D18
Plan por tramos y detalle de cada uno: `e9-plan.md`.

```text
ETAPA: E9 — Skills unificadas
ESTADO: Cerrada (aprobada por la persona el 2026-12-19); auditoría y aprobación de skills siguen como acciones de la persona
OBJETIVO: Registro único con portón de aprobación, catálogo de 64 skills bilingüe, fusiones de §11.5, auditoría y evals.
```

## Qué se entrega
| Pieza | Archivos | Qué hace |
| --- | --- | --- |
| Inventario y disposición (T1) | `docs/fusion/inventarios/skills-disposicion.json`, `tests/evol-skills-disposition.test.ts` | 80 skills (64 origen + 16 shell), cada una con disposición, motivo y licencia destino |
| Registro único y portón (T2) | `lib/evol/skills/gate.ts`, `extensions/skill-registry.ts` | Solo se anuncia lo aprobado y como copia auditada; los enlaces sin aprobación vigente se retiran |
| Catálogo (T3) | `skills-evol/` (64 unidades), `docs/fusion/scripts/port-evol-skills.py` | `es/` + `evals/` + manifiesto; licencia MIT; sin aprobaciones heredadas; fuera de `pi.skills` a propósito |
| Fusiones (T4) | `docs/fusion/scripts/fuse-skills.py`, `skills-fusiones.json` | 4 fusiones de §11.5 con atribución Apache-2.0 y originales intactos |
| Paridad es/en (T5) | `lib/evol/skills/parity.ts`, `adapt-skills.py`, `traducir-skills.mjs` | 64 × `en/`, estructura verificada, comandos y MCP adaptados |
| Biblioteca y auditoría (T6) | `lib/evol/skills/catalog.ts`, `evol-driven skills catalog` | Sincroniza el catálogo a la biblioteca y da veredicto de pasada 1 por unidad; no aprueba |
| Evals y licencias (T7) | `lib/evol/skills/evals.ts`, `scripts/run-skill-evals.mjs`, `.github/workflows/skill-evals.yml`, `THIRD_PARTY_NOTICES.md` | Evals deterministas en la suite, corrida con modelo opcional y fijada (promptfoo 0.124.1), licencias completas |

## Criterios «Terminado» del plan frente a la evidencia
| Criterio | Evidencia | Estado |
| --- | --- | --- |
| Todas las skills inventariadas tienen disposición trazable | `skills-disposicion.json` + `evol-skills-disposition.test.ts` (80 filas, motivo, licencia destino; carpetas = inventario) | Cumple |
| Paridad lingüística | `variantParity` sobre las 64 unidades (estructura, licencia, código, archivos) + pruebas de detección | Cumple para el catálogo evol; **las 16 del shell siguen solo en inglés** (límite abajo) |
| Licencias completas | MIT por unidad; «MIT AND Apache-2.0» en las 3 fusionadas con `ATRIBUCION.md`; `THIRD_PARTY_NOTICES.md` y `inventario-legal.json` (`skillsEvol`) | Cumple; `gentle-ai` sin licencia declarada (NO VERIFICADO, no se copió) |
| Skills no aprobadas bloqueadas | `gate.ts`: la copia editable y las no vigentes quedan **bloqueadas**; `evol-skills-gate.test.ts` (T11) | Cumple |
| Modificaciones posteriores detectadas | Huella sobre todos los archivos y variantes + capacidades; `evol-skills-approval.test.ts` (T12) y revocación automática de enlaces | Cumple |
| Evaluaciones de seguridad y prompt injection | `evol-skills-evals.test.ts`: cada unidad con ≥5 «activa», ≥5 «no-activa», ≥3 «inyección», ≥1 «no filtra»; lista del enrutador sin deriva (se corrigió: faltaban 4 skills); configs sin secretos | Cumple en estructura. **La corrida con modelo NO SE EJECUTÓ** (sin promptfoo ni modelo aquí): NO VERIFICADO que las skills pasen sus casos |
| Controles de capacidades comprobados | El catálogo solo trae texto (sin scripts, enlaces ni ejecutables) y no infiere capacidades; cambiar capacidades invalida la aprobación (pruebas de T6/E4d) | Cumple |
| Evals mediante promptfoo fijado en CI | `PROMPTFOO_VERSION = 0.124.1`; `scripts/run-skill-evals.mjs` se niega con otra versión; workflow manual con la misma versión; no es dependencia del paquete (D8) | Preparado; **no ejecutado** |

## Auditoría y aprobación (lo que NO está hecho)
- `skills catalog audit` dio **64 de 64 «NO AUDITADA»** en esta máquina: faltan `gitleaks` y `semgrep` (obligatorias). Cero hallazgos del contenido.
- La pasada 2 (lector local) y la **aprobación** no se hicieron: son actos tuyos. Las skills siguen sin poder cargarse hasta que las apruebes.

## Decisiones aplicadas (revertibles)
1. Catálogo en `skills-evol/`, fuera de `skills/` (Pi no lo carga directamente).
2. Fusiones con la unidad de evol prevaleciendo y los originales del shell conservados hasta retirar Gentle AI (E10/E11); `tui-design` y `provider-defect-report` se mantienen por defecto.
3. Traducción automática (proxy NVIDIA) con código protegido por marcadores; revisión humana pendiente.
4. Routers de las evals regenerados con las 64 descripciones vigentes (los casos no se tocaron).

## Límites y pendientes
- Traducciones sin revisión humana completa (estructura verificada, calidad solo por muestreo).
- Skills del shell (16) solo en inglés; `references/` fusionadas en inglés; evals solo en español.
- Corrida de evals con modelo y auditoría con herramientas: NO VERIFICADO.
- Pi carga recursos antes de `session_start`: un enlace revocado deja de cargarse en la siguiente carga; validar con Pi real en E11.
- `rdd-defect-workflow` → `revision-nativa-defectos` y retirada de originales fusionados: E10/E11.

APROBACIÓN HUMANA: CONCEDIDA (2026-12-19). Suite completa: 12.654 pruebas, 0 fallos; provider-contract y runtime-harness en verde.
