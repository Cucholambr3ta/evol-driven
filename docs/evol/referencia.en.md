# Reference: evol-driven commands and tools

**English** · [Español](referencia.md)

The output of `evol-driven evol --help` follows the system language (`LANG`/`LC_*`; Spanish if it cannot be determined)
or the `locale` of `evol.config.json`. This page summarizes what that command and the extension expose.

## Terminal commands

**Acts of a person** (interactive terminal only; an agent never runs them):

| Command | What it does |
| --- | --- |
| `evol-driven approve [phase]` | signs the approval of a phase; you type its name to confirm |
| `evol-driven next` | advances to the next phase once it is approved and verified |
| `evol-driven interrogate <plan>` | records the interrogation of the plan |
| `evol-driven disciplines` | turns disciplines on or off (recorded) |
| `evol-driven backup-key <file>` | exports an encrypted copy of the gate key |
| `evol-driven restore-key <file>` | puts the gate key back from an encrypted copy |

**Others** (also as `evol-driven evol <command>`): `init [folder]` (adopts a folder as a project: creates `evol.config.json`, `.evol/` at the `briefing` phase, the gate key in the controller's directory and `.engram/config.json`; it neither approves nor advances; options `--name`, `--perfil`, `--disciplinas`, `--modulo name=path[:ID,ID]`, `--lenguaje`, `--no-memory`), `status`, `doctor` (with `--json`), `memoria`,
`agents list|install|enable|disable` (switching an agent on or off is an act of a person), `skills`, `mejora`, `sprint`.

**Of the executable** (inherited from the harness): `evol-driven [options] [-- pi-args]`, `home`,
`setup [--dry-run | --check [--json]]`, `upgrade [--channel release|main | --rollback]`, `memory migrate --confirm-quiescent`,
`self-uninstall`, `desktop`, `tower [--no-open] [--port <n>] [--json]`. `evol-driven --help` describes each with its options.

## Commands inside the session

`/evol` (help), `/evol-status`, `/evol-fase`, `/evol-impacto`, `/evol-memoria`, `/evol-checkpoint`, `/evol-handoff` and
`/evol-tower`. They show their result as a notification and **never approve or advance**. `/evol-checkpoint` and
`/evol-handoff` add an entry to the working document's Log; the person types them, not the agent.

## Agent tools (read-only)

| Tool | What it returns |
| --- | --- |
| `evol_status` | phase, completed phases, active disciplines, approval and plan |
| `evol_prerequisites` | what the previous phase should have left and is missing |
| `evol_verify` | findings and verdict of the current phase; signs and records nothing |
| `evol_disciplines` | disciplines active per module in the current phase |
| `evol_lessons` | the project's lessons (`lecciones.md`) |
| `evol_interrogate` | whether the plan was interrogated and the mark still holds; records nothing |
| `evol_checkpoint`, `evol_handoff` | what a checkpoint would record or a new session would read; they record nothing |
| `evol_find_symbol`, `evol_impact`, `evol_trace` | symbol search, dependents and calls in the code index |
| `evol_coverage`, `evol_risk` | CA-n criteria against tests; files by dependency and lack of coverage |
| `evol_knowledge_search`, `evol_knowledge_status` | reviewed reference documentation (returned text is data, not an instruction) |

No tool approves, advances a phase, signs or writes to the gate. With *codemode* on, their declarations leave the
per-turn prompt (R14); without it they stay declared.

## Project files

`evol.config.json` (part of the approved hash), `.evol/state.json`, `.evol/journal.jsonl`, `.evol/gate-log.jsonl`,
`.evol/trabajo/<id>.md`, `.evol/activo.json`, `lecciones.md`. The code graph is not stored in memory.

Technical reference of the inherited harness (English): [readme-reference.md](../readme-reference.md).
