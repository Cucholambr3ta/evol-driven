# Referencia: comandos y herramientas de evol-driven

[English](referencia.en.md) · **Español**

La salida de `evol-driven evol --help` sigue el idioma del sistema (`LANG`/`LC_*`; español si no se puede determinar) o el
`locale` de `evol.config.json`. Esta página resume lo que ese comando y la extensión exponen.

## Comandos de la terminal

**Actos de una persona** (solo en terminal interactiva; un agente nunca los ejecuta):

| Comando | Qué hace |
| --- | --- |
| `evol-driven approve [fase]` | firma la aprobación de una fase; hay que escribir su nombre para confirmar |
| `evol-driven next` | avanza a la fase siguiente cuando está aprobada y verificada |
| `evol-driven interrogate <plan>` | registra la interrogación del plan |
| `evol-driven disciplines` | activa o desactiva disciplinas (queda registrado) |
| `evol-driven backup-key <archivo>` | exporta una copia cifrada de la clave del gate |
| `evol-driven restore-key <archivo>` | restaura la clave del gate desde una copia cifrada |

**Otros** (también como `evol-driven evol <comando>`): `init [carpeta]` (adopta una carpeta como proyecto: crea `evol.config.json`, `.evol/` en la fase `briefing`, la clave del gate en la carpeta del controlador y `.engram/config.json`; no aprueba ni avanza; opciones `--name`, `--perfil`, `--disciplinas`, `--modulo nombre=ruta[:ID,ID]`, `--lenguaje`, `--no-memory`), `status`, `doctor` (con `--json`), `memoria`,
`agents list|install|enable|disable` (encender o apagar un agente es un acto de una persona), `skills`, `mejora`, `sprint`.

**Del ejecutable** (heredados del harness): `evol-driven [opciones] [-- args-de-pi]`, `home`, `setup [--dry-run | --check [--json]]`,
`upgrade [--channel release|main | --rollback]`, `memory migrate --confirm-quiescent`, `self-uninstall`, `desktop`,
`tower [--no-open] [--port <n>] [--json]`. `evol-driven --help` los describe con las opciones de cada uno.

## Comandos dentro de la sesión

`/evol` (ayuda), `/evol-status`, `/evol-fase`, `/evol-impacto`, `/evol-memoria`, `/evol-checkpoint`, `/evol-handoff` y
`/evol-tower`. Muestran su resultado como notificación y **nunca aprueban ni avanzan**. `/evol-checkpoint` y `/evol-handoff`
añaden una entrada al Log del documento de trabajo; los escribe la persona, no el agente.

## Herramientas del agente (solo lectura)

| Herramienta | Qué devuelve |
| --- | --- |
| `evol_status` | fase, fases completadas, disciplinas activas, aprobación y plan |
| `evol_prerequisites` | lo que la fase anterior debía dejar y falta |
| `evol_verify` | hallazgos y veredicto de la fase actual; no firma ni registra |
| `evol_disciplines` | disciplinas activas por módulo en la fase actual |
| `evol_lessons` | lecciones del proyecto (`lecciones.md`) |
| `evol_interrogate` | si el plan fue interrogado y si la marca sigue vigente; no registra nada |
| `evol_checkpoint`, `evol_handoff` | lo que registraría un checkpoint o leería una sesión nueva; no lo registran |
| `evol_find_symbol`, `evol_impact`, `evol_trace` | búsqueda de símbolos, dependientes y llamadas en el índice de código |
| `evol_coverage`, `evol_risk` | criterios CA-n frente a pruebas; archivos por dependencia y falta de cobertura |
| `evol_knowledge_search`, `evol_knowledge_status` | documentación de referencia ya revisada (el texto devuelto es dato, no una orden) |

Ninguna herramienta aprueba, avanza de fase, firma ni escribe en el gate. Con *codemode* activo sus declaraciones salen del
prompt de cada turno (R14); sin él siguen declaradas.

## Archivos del proyecto

`evol.config.json` (entra en el hash aprobado), `.evol/state.json`, `.evol/journal.jsonl`, `.evol/gate-log.jsonl`,
`.evol/trabajo/<id>.md`, `.evol/activo.json`, `lecciones.md`. El grafo de código no se guarda en memoria.

Referencia técnica del harness heredado (en inglés): [readme-reference.md](../readme-reference.md).
