# E1 — Alcance realizado y backlog de renombrado

Fecha: 2026-12-05 · Rama: `fusion/e1-rebrand`

## Hecho en E1
- `package.json`: nombre `evol-driven`, versión `0.1.0`, `private: true`, bin `evol-driven` (apunta aún a `bin/gentle-shell.mjs`), repositorio `Cucholambr3ta/evol-driven`, keywords sin Gentle, sin `pi.image` remoto.
- Superficie visible del launcher (`bin/gentle-shell.mjs`, `lib/gentle-shell-launcher.ts`, `lib/gentle-shell-resume-hint.ts`; `runtime/` regenerado): el nombre del comando en ayuda y mensajes es `evol-driven`.
- Instalador: las versiones «antiguas» de los fixtures bajan de 3.x a 0.0.x (la línea 0.1.0 reinicia la numeración).
- README es/en, TRADEMARKS propio, logo propio (wordmark SVG), README y política de marcas heredados archivados en `docs/heredado/`; logo Gentle retirado.
- `THIRD_PARTY_NOTICES.md` + inventario reproducible `docs/fusion/legal/inventario-legal.json`.
- `publish.yml` queda inerte: todos sus jobs exigen `github.repository == 'Gentleman-Programming/gentle-shell'` y el paquete es `private` (T28/RN8).

## Backlog (no tocado en E1, por CLAUDE.md §3 «gradual»)
- Archivos `*gentle-shell*` (bin, lib, tests, schemas `gentle-shell.*/v1`), variables `GENTLE_*`, directorio `~/.gentle-shell`, marcador `.gentle-shell-home`.
- Identidad `npm:gentle-pi` en el launcher y `scripts/main-channel.mjs` / `installer-*` (SHELL_PACKAGE, repositorio upstream): se retira en E2/E10 (D16, D18).
- `lib/gentle-shell-desktop.ts`, `scripts/bundled-*.mjs`: textos con `gentle-shell` y rutas de layout.
- Node ≥ 24 y un único Node fijado (D7): toca el instalador; E2/E10.
- Textos de ayuda traducibles: E3 (i18n).

## Pendientes que requieren a la persona
- **Skills del origen** (64, `UNLICENSED`): la persona declaró el 2026-12-05 que fueron creadas y adaptadas desde terceros para Evol. Declaración registrada; en E9 cada skill debe llevar su procedencia/atribución de origen y licencia compatible (no verificado aquí).
- Texto de Apache-2.0: descargado y copiado en `LICENSES/Apache-2.0.txt` (autorizado el 2026-12-05).
- Licencia del binario `gentle-ai` (NO VERIFICADA) y de las imágenes heredadas.
