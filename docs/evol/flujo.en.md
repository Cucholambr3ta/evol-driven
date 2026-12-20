# evol-driven workflow

**English** · [Español](flujo.md)

evol-driven merges the phase pipeline with human approval from *evol-driven-system* and the inherited ODD flow (D3).
The agent works, verifies and stops; **only a person approves and advances**.

## Scales

| Scale | When | What it requires |
| --- | --- | --- |
| **encargo** (task) | bounded, low-risk work | result and proportional verification |
| **feature** | several tasks, relevant impact or continuity across sessions | working document and verification |
| **ciclo** (cycle) | work of an evol project with the six phases | phase artifacts, `verify` and the human gate |

High-risk work (security, integrity, privacy, authorization, irreversible data) is never an encargo. When in doubt the
more conservative scale is chosen and the person is asked. Without `evol.config.json` there is never a cycle.

## Cycle phases

`briefing → spec → plan → build → qa → retro`. A phase advances only if the active disciplines of each module verify
**and** a current human approval exists, signed over the hash of the artifacts. `[[COMPLETAR]]` markers block approval.
The plan also needs a valid interrogation or a signed human override (`--sin-interrogar`, reason of at least 10
characters, recorded as an override).

## Working document

One document per piece of work: `.evol/trabajo/<id>.md`; `.evol/activo.json` names the active one. States: `PENDIENTE`,
`AUTORIZADO`, `EN_EJECUCION`, `EN_VERIFICACION`, `BLOQUEADO`, `LISTO_PARA_APROBACION`, `APROBADO`, `CERRADO`; no skipped
steps. Only the person moves work to `AUTORIZADO` or `APROBADO`. Checkpoint and handoff are entries in that document's
Log (there is no second mechanism); the 0.5 `.evol/checkpoint.md` is read, never modified.

## Verdicts

- **PASS**: every mandatory check holds.
- **WARN**: a non-critical warning, documented with reason and evidence.
- **BLOCK**: a mandatory requirement fails or the risk is unacceptable. A WARN about `SecDD` or `PrivacyDD` becomes BLOCK.

When closing work the agent leaves the document at `LISTO_PARA_APROBACION` or `BLOQUEADO` and **stops**.

## Relation to ODD

The inherited ODD phase inference coexists with the evol phases (D55): the phase label still comes from tool activity,
and evol phases enter as aliases of `gentle_odd_phase` (briefing→authorizing, spec→deciding, plan→planning,
build→implementing, qa→checking, retro→closing). It is an interface signal, not the source of truth. The 0.5 disciplines
`ODD_API` and `ODD_OBS` are kept as aliases of OAPIDD and OBSDD (D15).

## Memory

Memory is **Engram**, through the connection the shell already had; there is no other client. The local journal
(`.evol/journal.jsonl`) is the source of truth and Engram a reconcilable projection (D26); topics carry the `evol/`
prefix (D11). If Engram is unavailable, pipeline events only warn; an explicit memory command fails with a clear message.
