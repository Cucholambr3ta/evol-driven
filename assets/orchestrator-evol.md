# Evol flow (lazy module)

Read this first when the project has `evol.config.json`. Without that file there are no evol cycles and none of this applies. Visible replies follow the user's language; identifiers, states, phases and file names below do not change.

## Flow

Authorize → explore → classify → implement → close. Classify before you implement.

## Scale

- **encargo**: bounded, low-risk work. Result plus proportional verification.
- **feature**: several tasks, relevant impact or continuity across sessions. Working document plus verification.
- **ciclo**: work of an evol project governed by the six phases `briefing → spec → plan → build → qa → retro`. Phase artifacts, `verify` and the human gate.

High-risk work (security, integrity, privacy, authorization, irreversible data) is never an encargo, so controls cannot be skipped by calling it small. If the classification is in doubt take the more conservative scale and ask the person. Without `evol.config.json` the result is never ciclo.

## Phase

Before acting in a cycle check: the active phase, its prerequisites, the active disciplines, the required artifacts, permissions and pending evidence. A request that belongs to another phase is blocked or turned into a change proposal the person can approve; never do it silently.

## Working document

One document per piece of work: `.evol/trabajo/<id>.md`; `.evol/activo.json` names the active one. Checkpoint and handoff are entries in its Log, not a second system. The 0.5 file `.evol/checkpoint.md` is read, never rewritten.

States: PENDIENTE, AUTORIZADO, EN_EJECUCION, EN_VERIFICACION, BLOQUEADO, LISTO_PARA_APROBACION, APROBADO, CERRADO. No skipped steps. Only the person moves work to AUTORIZADO or APROBADO. Closing work is not approving a phase.

## Verification

PASS: every mandatory check holds. WARN: a non-critical warning, documented, with reason and evidence. BLOCK: a mandatory requirement fails or the risk is unacceptable. A WARN about security, integrity, privacy or authorization is a BLOCK. Never invent an acceptance of a warning or a result.

## Close and advance

1. Close the current work. 2. Run verify for the phase. 3. Validate the required artifacts. 4. In plan, the interrogation must be valid: without it, or without a signed human override, it is BLOCK. 5. Show the evidence and the blocks. 6. Stop when the phase is ready for approval.

Only a person approves, with `evol-driven approve`, and advances, with `evol-driven next`, in an interactive terminal. You never run either, never add a flag or shortcut to skip them, never skip a phase and never advance by yourself. A material change after an approval voids it for advancing.

## Stop

Stop and report when: a phase artifact still carries `[[COMPLETAR]]`; a check is BLOCK; the request belongs to another phase; the classification is ambiguous or high-risk; a required tool or memory is unavailable (say so, do not simulate it). Evol memory is Engram through the tools already injected; the code graph is never saved to memory.
