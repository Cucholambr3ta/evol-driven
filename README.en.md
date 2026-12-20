<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/EVOL_LOGOTIPO_BLANCO.png">
    <img src="assets/brand/EVOL_LOGOTIPO_NEGRO.png" width="360" alt="Evol">
  </picture>
</div>

# evol-driven

**English** · [Español](README.md)

A coding agent for controlled development, built on [Pi](https://github.com/earendil-works/pi). It merges the
phase pipeline with signed human approval from *evol-driven-system* into an agent harness with Engram memory.

> **Status: 0.1.0, under integration, unpublished.** The package is `private`: it is not published to npm until the
> responsible person authorizes it. See `docs/fusion/` for the plan, baseline and per-stage reports.

## Origin and license

- Based on **gentle-shell** (package `gentle-pi`, MIT, © Mario Zechner and contributors), with no official
  relationship to or sponsorship by its authors. Copyright notices and third-party licenses are in
  [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- The inherited trademark policy is kept at [docs/heredado/TRADEMARKS-gentle-shell.md](docs/heredado/TRADEMARKS-gentle-shell.md);
  this product uses its own name and marks (see [TRADEMARKS.md](TRADEMARKS.md)).
- The base project's original README is kept at [docs/heredado/README-gentle-shell.md](docs/heredado/README-gentle-shell.md).

## Workflow

A six-phase pipeline (`briefing → spec → plan → build → qa → retro`) merged with ODD: proportional exploration, a
working document, delegation with a reason and observed evidence, plus an optional *native review*. Each phase advances
only with verified disciplines **and** a signed human approval; the agent never approves or advances.
Details in [docs/evol/flujo.en.md](docs/evol/flujo.en.md); the inherited ODD is in [docs/readme-reference.md](docs/readme-reference.md#organic-driven-development).

## Usage

```bash
pnpm install        # needs Node ≥ 24
evol-driven --help
evol-driven evol --help   # pipeline commands
evol-driven init          # adopt the current folder as an evol project
evol-driven doctor        # read-only diagnosis
```

- Commands, `/evol-*` session commands and agent tools: [docs/evol/referencia.en.md](docs/evol/referencia.en.md).
- Security, privacy, compatibility with evol 0.5 and recovery: [docs/evol/seguridad.en.md](docs/evol/seguridad.en.md).
- Inherited technical reference of the harness (English): [docs/readme-reference.md](docs/readme-reference.md).
- Plan, decisions and reports of each stage: `docs/fusion/`.
