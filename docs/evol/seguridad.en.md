# Security, privacy, compatibility and recovery

**English** · [Español](seguridad.md)

Summary for users. Design and evidence are in `docs/fusion/e0s/` and the stage reports.

## Threat model

The agent (and any extension or skill running in its process) can run `bash`, write code, spawn child processes and follow
hostile instructions. **Every control inside the agent's process is complementary, not a boundary** (D22). Only a person
approves, at the host's real terminal. Other processes of the same user account are outside the model (D41).

## Protected mode

- **Linux (only one in 0.1.0, D38):** the agent runs in an OS sandbox (bubblewrap) and a controller outside the sandbox
  keeps the gate key, the gate-log and the anchor. Inside the sandbox, `.evol/`, `evol.config.json` and `.pi/` are
  read-only, and there is no key or host terminal. The agent's channel only answers `status` and `verify`.
- **macOS and Windows (D39):** non-agentic work runs (`status`, `verify`, reports, `doctor`); protected agentic cycles are
  refused with a clear message (fail closed).
- **No user namespaces (D54):** fail closed, no degraded mode; `doctor` detects it and explains how to enable it.
- **Declared limits (D52):** the sandbox shares the host network (internet and the local Engram); there is no network
  filtering. Project separation in Engram is by name, not by permission (D51). A vulnerable kernel or bubblewrap voids the
  guarantee. NOT VERIFIED here: sandbox with a real provider, subagents inside the sandbox, and WSL/containers.

## The gate

Approval is signed with HMAC over the hash of the artifacts, chained in `.evol/gate-log.jsonl`, from an interactive
terminal by typing the phase name. There is no `--yes` and no approval from the agent. Turning off a discipline or a
mandatory agent is also a recorded human act (D43). `verify` blocks if a mandatory agent is missing.

## Privacy and data

- **Local first:** state lives in `.evol/` and in the controller's store; the code graph does not go to memory.
- **Engram** receives a projection of the journal with `evol/…` topics; the project is identified as `evol-<projectId>`
  (UUID from `state.json`, no names or paths) in `.engram/config.json` (D51).
- **Network:** only what you configure (model provider, loopback Engram, and the skills-audit reader towards the endpoint
  you set). External tools (gitleaks, semgrep, etc.) are optional and never installed on their own (D8).
- **Retention (D49):** 30 days for local logs and 90 for CI artifacts. NOT VERIFIED: automatic log rotation is not checked
  end to end.

## Compatibility with evol 0.5 projects

An evol 0.5 project is resumed without rewriting it: `state.json`, cycles, `journal.jsonl`, `checkpoint.md` and the
original gate-log are read (the chain verifies and the next approval chains without touching earlier lines). The
`ODD_API`/`ODD_OBS` aliases and `memory.wing` are recognized. Tested with a rebuilt project and the real evol 0.5.0 gate-log.

## Recovery

| What is lost | How to recover |
| --- | --- |
| Gate key | `evol-driven restore-key <file>` from the `backup-key` copy (encrypted, interactive terminal only) |
| Damaged journal line | the journal tolerates half-written lines; the rest is read |
| Half-done install | `evol-driven setup` is idempotent and resumes progress (`evol-driven-setup.log.jsonl`) |
| `state.json` or configuration | there is no restore command: they rely on git. Without a key copy a project cannot approve |

To check the installation: `evol-driven doctor` (read-only; `--json` for machines).
