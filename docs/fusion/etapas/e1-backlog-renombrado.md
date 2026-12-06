# E1 — Alcance realizado y backlog de renombrado

Fecha: 2026-12-05 · Rama: `fusion/e1-rebrand`

## Hecho en E1
- `package.json`: nombre `evol-driven`, versión `0.1.0`, `private: true`, bin `evol-driven` (apunta aún a `bin/gentle-shell.mjs`), repositorio `Cucholambr3ta/evol-driven`, keywords sin Gentle, sin `pi.image` remoto.
- Superficie visible del launcher (`bin/gentle-shell.mjs`, `lib/gentle-shell-launcher.ts`, `lib/gentle-shell-resume-hint.ts`; `runtime/` regenerado): el nombre del comando en ayuda y mensajes es `evol-driven`.
- Instalador: las versiones «antiguas» de los fixtures bajan de 3.x a 0.0.x (la línea 0.1.0 reinicia la numeración).
- README es/en, TRADEMARKS propio, logo oficial de la marca Evol (ver «Marca visual»; el wordmark provisional de E1 se retiró), README y política de marcas heredados archivados en `docs/heredado/`; logo Gentle retirado.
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

## Marca visual (2026-12-06, rama `fusion/e1b-marca-visual`)
Fuente: repositorio de branding de la persona (`/mnt/evol-dev/workspaces/evol-branding`, `BRAND_MANIFEST.md`). El
logotipo y la O de Buddy están protegidos: no se redibujan ni se proponen alternativas.

| Punto | Estado |
|---|---|
| Logotipo e isotipo oficiales en `assets/brand/` (copiados sin cambios, hashes en `BRAND_ASSETS.json`, comprobados contra los hashes del manifiesto) | Hecho. Sustituye el wordmark provisional de E1, que contradecía el manifiesto |
| README es/en, `package.json`, TRADEMARKS y avisos apuntan al logotipo oficial | Hecho |
| Temas de terminal `Evol` (oscuro, por defecto) y `Evol Light`, derivados de los tokens del tema `14-minimal-line-art` con `docs/fusion/scripts/derivar-tema.mjs`; contraste WCAG verificado en pruebas | Hecho. Los 7 roles de marca se usan tal cual; **los demás roles (éxito, error, sintaxis, fondos de herramienta) son derivados y esperan aprobación del propietario**. Único color extra de marca: ámbar de Buddy `#FFB300` |
| Temas de Gentle (`Gentle`, `Gentleman-Cute`, `Gentleman-Sexy`) | Retirados |
| Asistente de instalación (`assets/install-wizard`): paleta Evol, isotipo oficial, título | Hecho (solo capa visual). Sus textos «Gentle Shell» y comandos se rehacen con el setup unificado (E10) |
| Tower (`web/tower`): título y logotipo del encabezado | Parcial. La **escena pintada** (`art.ts`, `scene.ts`: torre en píxeles, personajes con bigote, «THE GENTLEMAN CLUB», paleta morado/rosa) necesita un rediseño con Buddy: decisión de marca pendiente. Hasta entonces el resto del CSS conserva su paleta |
| Herdr (`herdr/mods`, `herdr/themes`, `herdr/layouts`) y `design/` | Pendiente: pantallas y tokens basados en Gentleman-Cute; rediseño con el sistema de la marca |
| Iconos Fine Line del pack de la marca | No incluidos: su índice de licencias no concede distribución a terceros |
| Tipografías Manrope y Atkinson Hyperlegible | Solo en superficies web (primera en la pila del asistente); no se empaquetan fuentes. Verificar licencia (OFL) antes de empaquetarlas |

## Cierre
APROBACIÓN HUMANA: APROBADA por la persona el 2026-12-06. Lo no migrado (renombrado interno `GENTLE_*`/`gentle-*`, textos heredados) queda como backlog gradual con dueño en E3, E10 y E11; la marca visual de Tower, Herdr y `design/` queda como trabajo aparte de la persona (rediseño de Tower en carpeta separada).
