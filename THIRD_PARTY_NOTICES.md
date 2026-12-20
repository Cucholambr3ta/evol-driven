# Avisos de terceros / Third-party notices

Generado a partir de `docs/fusion/legal/inventario-legal.json` (script `docs/fusion/scripts/inventario-legal.mjs`). Solo declara lo que cada componente informa; lo no verificado se marca así.

## Proyecto base / Base project

- **gentle-shell** (paquete `gentle-pi` 5.1.0): licencia MIT, © 2025 Mario Zechner. Aviso completo en [LICENSE](LICENSE). Este producto es un fork independiente; no tiene relación oficial con sus autores.

## Dependencias de producción y peer

| Paquete | Versión | Licencia |
|---|---|---|
| @earendil-works/pi-coding-agent (peer) | 1.8.0 | MIT |
| @earendil-works/pi-ai (peer) | 1.8.0 | MIT |
| @earendil-works/pi-tui (peer) | 1.8.0 | MIT |
| typebox (peer) | 1.1.38 | MIT |
| yaml | 2.9.0 | ISC |
| @ff-labs/fff-node | 0.10.6 | MIT |
| @heyhuynhgiabuu/pi-pretty | 0.6.27 | MIT |
| @isaacs/nonrecursive-glob-match | 1.1.0 | BlueOak-1.0.0 |
| @shikijs/cli | 4.2.0 | MIT |
| @shikijs/core | 4.2.0 | MIT |
| @shikijs/engine-javascript | 4.2.0 | MIT |
| @shikijs/engine-oniguruma | 4.2.0 | MIT |
| @shikijs/langs | 4.2.0 | MIT |
| @shikijs/primitive | 4.2.0 | MIT |
| @shikijs/themes | 4.2.0 | MIT |
| @shikijs/types | 4.2.0 | MIT |
| @shikijs/vscode-textmate | 10.0.2 | MIT |
| @ts-morph/common | 0.29.1 | MIT |
| @types/hast | 3.0.4 | MIT |
| @types/mdast | 4.0.4 | MIT |
| @types/unist | 3.0.3 | MIT |
| @ungap/structured-clone | 1.3.2 | ISC |
| ansis | 4.3.1 | ISC |
| balanced-match | 4.0.4 | MIT |
| brace-expansion | 5.0.12 | MIT |
| cac | 7.0.0 | MIT |
| ccount | 2.0.1 | MIT |
| character-entities-html4 | 2.1.0 | MIT |
| character-entities-legacy | 3.0.0 | MIT |
| code-block-writer | 13.0.3 | MIT |
| comma-separated-tokens | 2.0.3 | MIT |
| dequal | 2.0.3 | MIT |
| devlop | 1.1.0 | MIT |
| fdir | 6.5.0 | MIT |
| ffi-rs | 1.3.2 | MIT |
| hast-util-to-html | 9.0.5 | MIT |
| hast-util-whitespace | 3.0.0 | MIT |
| html-void-elements | 3.0.0 | MIT |
| mdast-util-to-hast | 13.2.1 | MIT |
| micromark-util-character | 2.1.1 | MIT |
| micromark-util-encode | 2.0.1 | MIT |
| micromark-util-sanitize-uri | 2.0.1 | MIT |
| micromark-util-symbol | 2.0.1 | MIT |
| micromark-util-types | 2.0.2 | MIT |
| minimatch | 11.0.9 | BlueOak-1.0.0 |
| oniguruma-parser | 0.12.2 | MIT |
| oniguruma-to-es | 4.3.6 | MIT |
| path-browserify | 1.0.1 | MIT |
| picomatch | 4.0.7 | MIT |
| property-information | 7.2.0 | MIT |
| regex | 6.1.0 | MIT |
| regex-recursion | 6.0.2 | MIT |
| regex-utilities | 2.3.0 | MIT |
| shiki | 4.2.0 | MIT |
| space-separated-tokens | 2.0.2 | MIT |
| stringify-entities | 4.0.4 | MIT |
| tinyglobby | 0.2.17 | MIT |
| trim-lines | 3.0.1 | MIT |
| ts-morph | 28.0.0 | MIT |
| unist-util-is | 6.0.1 | MIT |
| unist-util-position | 5.0.0 | MIT |
| unist-util-stringify-position | 4.0.0 | MIT |
| unist-util-visit | 5.1.0 | MIT |
| unist-util-visit-parents | 6.0.2 | MIT |
| vfile | 6.0.3 | MIT |
| vfile-message | 4.0.3 | MIT |
| zwitch | 2.0.4 | MIT |

**ts-morph 28.0.0 (E4b, D7).** Dependencia directa, versión exacta, sin scripts de instalación. La usa el indexador de código nativo (`lib/evol/codeintel/`) para resolver llamadas, herencia e importaciones de TypeScript/JavaScript; no hay alternativa en la biblioteca estándar. Trae `@ts-morph/common`, `code-block-writer`, `path-browserify`, `tinyglobby` (con `fdir` y `picomatch`) y `minimatch` (con `brace-expansion` y `balanced-match`, `@isaacs/nonrecursive-glob-match`); todas MIT salvo `minimatch` y `@isaacs/nonrecursive-glob-match`, que declaran **BlueOak-1.0.0** (licencia permisiva; el texto va con cada paquete). Se instaló respetando `minimumReleaseAge` (4320 min) y `trustPolicy: no-downgrade`; ts-morph 28.0.0 se publicó el 2026-04-12.

## Binarios por plataforma de dependencias opcionales

`@ff-labs/fff-node` y `ffi-rs` traen un paquete binario por plataforma como dependencia opcional; solo se instala el de la
máquina. Versiones del lockfile: `@ff-labs/fff-bin-*` 0.10.6 (android-arm64, darwin-arm64, darwin-x64, linux-arm64-gnu,
linux-arm64-musl, linux-x64-gnu, linux-x64-musl, win32-arm64, win32-x64) y `@yuuang/ffi-rs-*` 1.3.2 (android-arm64,
darwin-arm64, darwin-x64, linux-arm-gnueabihf, linux-arm64-gnu, linux-arm64-musl, linux-x64-gnu, linux-x64-musl,
win32-arm64-msvc, win32-ia32-msvc, win32-x64-msvc). Licencia **MIT** verificada en las copias instaladas de
`@ff-labs/fff-bin-linux-x64-gnu` y `@yuuang/ffi-rs-linux-x64-gnu` y en sus paquetes padre; las demás plataformas
**NO VERIFICADO** una a una (misma publicación y mismo padre MIT).

## Skills incluidas (heredadas del proyecto base)

- **Apache-2.0**: branch-pr, chained-pr, cognitive-doc-design, comment-writer, design, gentle-ui-design, issue-creation, judgment-day, provider-defect-report, rdd-defect-workflow, skill-creator, skill-improver, tui-design, work-unit-commits
- **Sin licencia declarada en el SKILL.md (cubierta por la MIT del proyecto base, NO VERIFICADO)**: gentle-ai
- **MIT**: skill-registry

## Catálogo de skills de evol (E9)

- `skills-evol/` (64 unidades, es/en): código y texto propios del proyecto, licencia **MIT** (D19). Origen: evol-driven-system v0.5.0 (mismo titular); las variantes en inglés se generaron por traducción automática a partir del texto en español (sin revisión humana completa; ver `docs/fusion/etapas/e9-plan.md`).
- **MIT AND Apache-2.0** (fusión con skills del shell, texto original conservado sin cambios en `references/` y atribución en `references/ATRIBUCION.md`): `incorporar-skill` (con `skill-creator`), `evaluar-skill` (con `skill-improver`), `diseno-frontend` (con `gentle-ui-design`; autor gentleman-programming).
- Los `evals/` usan **promptfoo 0.124.1** (MIT, herramienta externa opcional detectada en runtime, D8): no se empaqueta ni se instala; `scripts/run-skill-evals.mjs` se niega a correr con otra versión. Inventario reproducible en `docs/fusion/legal/inventario-legal.json` (`skillsEvol`).

El texto completo de la licencia Apache-2.0 está en [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt) (descargado de https://www.apache.org/licenses/LICENSE-2.0.txt el 2026-12-05, sha256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`).

## Binarios externos / External binaries

- **gentle-ai** (binario opcional, versión fijada 5.1.0; github.com/Gentleman-Programming/gentle-ai): licencia **MIT**, verificada el 2026-12-05 con la API de GitHub (`LICENSE`). Ya no se descarga en `postinstall`: solo `evol-driven setup`, tras confirmación explícita y con SHA-256 fijado. No se redistribuye en este paquete.
- **Engram** (servidor de memoria, github.com/Gentleman-Programming/engram): licencia **MIT**, verificada el 2026-12-05. Se instala aparte.
- **gentle-engram** (paquete npm `gentle-engram`, 0.8.0): licencia **MIT**, verificada el 2026-12-05 con `npm view`.
- **Paquetes opcionales que `evol-driven setup` puede instalar con tu confirmación** (licencia **MIT**, verificada el 2026-12-19 con `npm view`; no se empaquetan): `pi-web-access` 0.49.0, `pi-btw` 0.11.0, `pi-intercom` 0.19.0, `pi-lens` 4.7.0.

## Activos

- `assets/brand/*`: logotipo e isotipo oficiales de la marca Evol (propiedad del responsable del proyecto), copiados sin modificar desde el repositorio de branding; hashes en `assets/brand/BRAND_ASSETS.json`. No se redibujan ni se alteran.
- `assets/sounds/*.wav`: tonos sintéticos originales del proyecto base, con receta de reproducción en `assets/sounds/LICENSE.md`.
- **Evol Tower (`web/tower`)**: diseño espacial «Nexus» (capas del piso, puerta y geometría en `web/tower/public/nexus/`) y sprite de Buddy (`web/tower/public/identidad/front.png`): obra propia del responsable del proyecto, distribuida con el producto bajo MIT (confirmado por la persona el 2026-12-20). Tipografías **Manrope** (© 2018 The Manrope Project Authors) y **Atkinson Hyperlegible** (© 2020 Braille Institute of America, Inc.), ambas bajo **SIL Open Font License 1.1**; el texto de cada licencia viaja junto a la fuente en `web/tower/dist/identidad/`. Dependencia de la vista: `mermaid` (MIT, para diagramas); `vite` y `typescript` solo en tiempo de compilación. La vista no hace peticiones a hosts externos (comprobado en ET5).
- Imágenes de `docs/assets`, `docs/images`, `docs/heredado` y `herdr/`: heredadas del proyecto base; procedencia y licencia **NO VERIFICADAS** (backlog E1). Las capturas y banners con marca Gentle no son marca propia (ver TRADEMARKS.md).

## Reglas de auditoría de skills (E4d)

- `rules/semgrep/*`: reglas propias de semgrep para auditar skills, copiadas de evol-driven-system (mismo titular, licencia **MIT**). Se ejecutan con semgrep, herramienta externa opcional detectada en runtime (D8) que no se empaqueta. E4d no añade dependencias npm nuevas.
