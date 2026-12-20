# Dependencias de evol-driven

Inventario de lo que el paquete declara y por qué. El detalle transitivo, con hashes, está en
[docs/fusion/evidencias/sbom.cdx.json](docs/fusion/evidencias/sbom.cdx.json) (CycloneDX 1.5, generado por
`node scripts/generate-sbom.mjs` solo desde `package.json` y `pnpm-lock.yaml`; `--check` falla si difiere). Licencias y avisos:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Un cambio de dependencia se justifica aquí y regenera el SBOM (D7, D28).

## Entorno

| Requisito | Valor | Motivo |
| --- | --- | --- |
| Node | `>=24.0.0` | `node:sqlite`, `fs.globSync` (D7) |
| Gestor | pnpm 11.1.1 (`packageManager`) | políticas `minimumReleaseAge`, `trustPolicy`, `blockExoticSubdeps` en `pnpm-workspace.yaml` |
| Pi | `1.8.0` exacta (D44) | cada actualización es un cambio controlado |

## Dependencias de producción

| Paquete | Versión | Para qué |
| --- | --- | --- |
| `@heyhuynhgiabuu/pi-pretty` | 0.6.27 | presentación de la salida del agente (heredada) |
| `ts-morph` | 28.0.0 | indexador de código propio (`evol_find_symbol`, `evol_impact`, `evol_trace`) |
| `yaml` | 2.9.0 | lectura de configuración y frontmatter de skills y agentes |

## Peer (las aporta Pi)

| Paquete | Rango | Para qué |
| --- | --- | --- |
| `@earendil-works/pi-coding-agent` | `>=1.2.0` (probado con 1.8.0) | host de la extensión |
| `@earendil-works/pi-ai`, `@earendil-works/pi-tui` | `*` | tipos y UI de Pi |
| `typebox` | `*` | esquemas (sustituye a `zod`, D7) |

## Desarrollo

`@earendil-works/pi-ai`, `pi-coding-agent` y `pi-tui` 1.8.0 (exactas), `@types/node` ^24.13.3, `typescript` ^5.9.3.
La interfaz web de Tower (`web/tower`) tiene su propio `package.json` y lockfile; su única dependencia es `mermaid`, y se
compila antes de empaquetar (`build:tower`).

## Fuera de producto, opcionales o externas

Se detectan en ejecución y nunca se empaquetan ni se instalan sin confirmación (D8): `gitleaks`, `semgrep`, `bandit`,
`osv-scanner`, `guarddog`, `promptfoo`, Graphviz, WordCraft/VectorCraft, el binario `gentle-ai` de la revisión nativa y
Engram con `gentle-engram` (memoria, según [CLAUDE.md](CLAUDE.md) §4). Retiradas del producto: `zod`,
`@modelcontextprotocol/sdk`, MemPalace, GitNexus.
