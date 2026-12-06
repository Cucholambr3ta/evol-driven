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

The inherited harness works with **ODD (Organic Driven Development)**: proportional exploration, a feature
document, delegation with a reason and observed evidence, plus a *native review* chosen by the person. Details in
[docs/readme-reference.md](docs/readme-reference.md#organic-driven-development). The merge with the phase pipeline
and its human gate (D3) arrives in later stages.

## Usage

```bash
pnpm install        # needs Node ^22.19.0 || >=23.6.0 (moving to ≥ 24 in a later stage)
evol-driven --help
```

Inherited technical reference of the harness: [docs/readme-reference.md](docs/readme-reference.md).
Human-only commands (`approve`, `next`) arrive in later plan stages.
