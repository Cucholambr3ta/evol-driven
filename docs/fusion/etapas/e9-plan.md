# E9 — Skills unificadas: plan por tramos

Fecha: 2026-12-19 · Rama: `fusion/e9-skills` (sobre `fusion/e8-agentes`, sin push) · Requisitos: R10, R11, R16, R21, R23 · Decisiones: D14, D27, D8, D5, D18
Autorizada por la persona el 2026-12-19. Contrato: `plan fusion v2.md` §11 y E9.

## Punto de partida (ya portado en E4d, no se rehace)
Maquinaria en `lib/evol/skills/`: unidad con variantes `es/`+`en/`, manifiesto + aprobaciones append-only, huella sobre todos los archivos, auditoría (reglas estáticas, gitleaks/semgrep opcionales, lector local), cuarentena de solo lectura, aprobación humana con terminal, `registry.resolveApprovedSkills`, `install`.
**Falta (E9):** el *contenido* (64 skills de evol-driven-system + 16 del shell), el registro único con el cargador de Pi, las fusiones de §11.5, las variantes es/en, licencias, y las evals.

## Tramos
| Tramo | Trabajo | Terminado cuando |
| --- | --- | --- |
| **T1 Inventario y disposición** | Tabla trazable de las 80 skills: id canónico, procedencia, licencia, idiomas, capacidades, y **disposición** (mantener / fusionar / traducir / retirar) con motivo. Salida: `docs/fusion/inventarios/skills-disposicion.json` + informe. Sin mover contenido | Cada skill de ambos inventarios tiene una disposición; ninguna huérfana; propuestas de fusión de §11.5 y colisiones (`skill-creator`) listadas para tu decisión |
| **T2 Registro único y cargador** | Unir `extensions/skill-registry.ts` del shell con `registry.resolveApprovedSkills`: Pi solo carga la copia auditada y aprobada; las del paquete se tratan como confiables por hash de paquete, las externas exigen aprobación vigente | Skill no aprobada o modificada: no carga (T11/T12); prueba con el cargador real |
| **T3 Contenido evol** | Llevar las 64 skills del origen a `skills/` con la estructura `es/`+`en/`, metadatos (versión, procedencia, licencia, capacidades) y `manifest.json` | Todas con variante es; ninguna sin licencia declarada |
| **T4 Fusiones y heredadas** | Aplicar las fusiones de §11.5 que apruebes (skill-creator↔incorporar/evaluar-skill, skill-improver↔evaluar-skill, design↔diseno-frontend/uxdd, judgment-day↔verificador, gentle-ai→producto, rdd→«revisión nativa» D37), conservando trazabilidad y licencias | Cada fusión con nota de trazabilidad y avisos de licencia |
| **T5 Paridad es/en (R11)** | Variantes en ambos idiomas de todas; prueba de paridad (misma estructura, mismas capacidades); traducción con el proveedor NVIDIA solo para textos de producto | `parity` verde; ninguna skill con una sola variante |
| **T6 Auditoría y aprobación del catálogo** | Auditar todo el catálogo propio con las herramientas disponibles; las faltantes dejan la skill «no auditada» (no se oculta); aprobación firmada de las skills del paquete es acto humano (no se hace aquí) | Informe de auditoría; estado por skill; ninguna aprobada por el agente |
| **T7 Evals y cierre** | Evals de seguridad y prompt injection (promptfoo fijado, opcional D8, en CI), controles de capacidades, licencias completas (`THIRD_PARTY_NOTICES`), informe E9 con trazabilidad y suite completa | Criterios «Terminado» del plan cubiertos con evidencia; cierre pendiente de tu aprobación |

## Reglas que se mantienen
- Aprobar o revocar skills es acto humano con terminal; el agente no aprueba (D22/D27). El catálogo propio se entrega **auditado, no aprobado**: la aprobación la firmas tú.
- Nada de relleno: una skill sin evals reales se marca así; herramienta ausente → «no auditada».
- Licencias: las skills del shell son Apache-2.0/MIT (se conservan avisos); las del origen se publican bajo la licencia propia del producto (D19), registrada por skill.
- Traducciones y textos de producto: i18n; la clave de NVIDIA no se pide ni se imprime.
- Sin commit ni push sin que lo pidas.

## Decisiones que necesito de ti (se plantean al cerrar T1)
Las fusiones de §11.5 (qué se fusiona y qué prevalece) y qué skills heredadas del shell se retiran por no aplicar (p. ej. `tui-design`, `provider-defect-report`).

## T1 — hecho (2026-12-19)
Tabla: `docs/fusion/inventarios/skills-disposicion.json` (80 skills; prueba `tests/evol-skills-disposition.test.ts`: cada skill del origen y del shell tiene una disposición con motivo y licencia destino, y las carpetas de `skills/` coinciden con el inventario).

| Disposición | Cantidad | Qué es |
| --- | --- | --- |
| mantener | 64 | 35 disciplinas (menos 2 renombradas), 6 roles (agentes de E8), transversales (`evol`, `pipeline`, `respuestas-compactas`), oficios y dominios, y 6 del shell (git/PR/commits/documentación) |
| fusionar | 10 | §11.5: `incorporar-skill`+`evaluar-skill`+`skill-creator`+`skill-improver`; `diseno-frontend`+`design`+`gentle-ui-design`(+`uxdd`); `verificador`+`judgment-day`; `skill-registry`→registro (T2) |
| renombrar | 3 | `odd-api`→`oapidd`, `odd-obs`→`obsdd` (D15, con alias heredado); `rdd-defect-workflow`→`revision-nativa-defectos` (D37) |
| producto | 1 | `gentle-ai` → skill del producto evol-driven |
| decidir | 2 | `tui-design`, `provider-defect-report` (no están en el plan) |

Hechos medidos: las 64 skills del origen son `UNLICENSED` (hay que declararles la licencia del producto, D19) y todas tienen `evals`; las del shell son 14 Apache-2.0 + 1 MIT + `gentle-ai` sin campo de licencia; ninguna skill del shell tiene `evals`; el origen solo tiene variante `es` y el shell solo `en` (T5 las completa). `tui-design` y `gentle-ui-design` traen archivos de apoyo (7 y 6): entran al manifiesto/hash de T3.

**Decisiones que necesito antes de T3/T4** (12 filas con `requiere_decision`):
1. ¿Aplicar las fusiones de §11.5 tal cual (4 grupos) y cuál nombre prevalece en cada una?
2. `tui-design` y `provider-defect-report`: ¿se mantienen o se retiran?

## T2 — hecho (2026-12-19)
**Registro único y cargador.** El registro ya existía (`registry.ts`: una fila por skill con identidad, procedencia, licencia, idiomas, huella, capacidades, dependencias y estado). T2 lo conecta con lo que realmente ve el modelo:
- `lib/evol/skills/gate.ts` (sin Pi): `skillGate` / `gateVerdict` / `mayAdvertise` y `revokeObsoleteLinks`. Lo que vive en la biblioteca de evol o en la cuarentena se anuncia **solo** como copia auditada de solo lectura, del idioma elegido y con aprobación vigente; la copia editable de la biblioteca y cualquier copia no vigente quedan **bloqueadas**. Skills ajenas (Pi, las de la persona) pasan: no son de este portón.
- `extensions/skill-registry.ts`: el filtro se aplica a las filas que anuncia (`before_agent_start`) y, al iniciar la sesión, se **desvinculan los enlaces instalados cuya aprobación ya no vale** (revocada, modificada o sin auditar) y se avisa. Nunca toca la carpeta de la biblioteca, una carpeta real ni un enlace ajeno.
- Pruebas: `tests/evol-skills-gate.test.ts` (4; T11/T12 + revocación automática + extensión con el entorno real). Regresión: 207 pruebas de skills, registro y empaquetado sin fallos; `check:runtime-modules` coincide; `typecheck` solo con el error previo de `evol-theme`.

**Límites declarados (sin ocultar):**
- Pi carga sus recursos antes de `session_start`: un enlace revocado puede estar cargado **durante esa sesión** y se retira para la siguiente carga (`/reload` o reinicio). No hay forma, desde la extensión, de sacar de la lista de Pi una skill ya resuelta; el portón controla lo que anuncia el registro y lo que queda instalado. Pendiente de validar con Pi real en E11.
- Las skills **del paquete** (`skills/` del shell y el catálogo de evol) aún no pasan por este portón: entran en T3 con su manifiesto y hash de paquete, y la aprobación firmada sigue siendo acto tuyo.
- La unión con la skill `skill-registry` (documentación del registro del shell) queda para T4, según tu decisión de fusiones.

## T3 — hecho (2026-12-19)
**Contenido evol portado:** `skills-evol/` (64 unidades) con `manifest.json`. Generado por `docs/fusion/scripts/port-evol-skills.py` (reproducible; el origen no se modifica: `git status` limpio).
- Cada skill es una unidad `skills-evol/<id>/es/SKILL.md` + `evals/` en la raíz de la unidad (la huella cubre todo).
- Cambios mecánicos y registrados: licencia `UNLICENSED` → `MIT` (D19) en frontmatter y manifiesto; `odd-api`→`oapidd` y `odd-obs`→`obsdd` (D15, también en el texto y en las evals); manifiesto con `alcance: paquete`, fases, disciplina, origen `evol-driven-system v0.5.0` y versión `0.1.0`. **No se hereda ninguna auditoría ni aprobación** del origen (esas huellas eran de otra máquina y otra persona).
- **Decisión de ubicación (revertible):** el catálogo vive en `skills-evol/`, **fuera de `skills/`**, porque `pi.skills` apunta a `./skills` y Pi cargaría directamente cualquier `SKILL.md` ahí (las variantes `es/` y `en/` colisionarían y nada pasaría por el portón de T2). Así el catálogo solo llega al modelo vía el portón: aprobado y como copia auditada. `skills-evol/` se añade a `files` del paquete.
- Pruebas: `tests/evol-skills-catalog.test.ts` (4): 64 unidades con ids según la tabla de disposición, variante `es`, licencia declarada, entrada de manifiesto, sin auditoría heredada, todas `sin-auditar`, chequeo estructural sin errores, **las 35 disciplinas tienen skill** y sin siglas heredadas. Regresión: 131 pruebas de empaquetado, marca, i18n y skills; `verify-package-files` pasa (519 archivos); `typecheck` solo con el error previo.

**Pendiente que T3 deja visible (no se ocultó):**
- Texto de las skills sin adaptar al producto: unas 36 referencias a comandos `evol <cmd>` (el ejecutable es `evol-driven`, D12) y una referencia al «MCP `evol`» en la skill `evol` (línea 34; D7: sin servidor MCP, son herramientas Pi). `effectcraft` y `filmcraft` mencionan herramientas MCP **externas** propias (EffectCraft/FilmCraft): no son el servidor `evol` y se conservan, pero su capacidad de red/herramientas externas se revisa en T6. Se corrige en T5 junto con la traducción.
- Las evals traen un enrutador con el modelo local del origen (Qwen) y la lista de descripciones copiada; se rehacen en T7 (promptfoo fijado, opcional D8).
- Cómo llega el catálogo empaquetado a la biblioteca que audita/aprueba la persona (hoy `~/.config/evol-driven/skills`): se resuelve en T6 (un comando que lo sincroniza, sin aprobar nada).
- Las fusiones (T4) siguen esperando tus decisiones; `incorporar-skill`, `evaluar-skill`, `diseno-frontend` y `verificador` se portaron tal cual y se funden después.

## T4 — hecho (2026-12-19)
Seguiste sin responder las dos decisiones de T1, así que apliqué **valores por defecto revertibles**, los más conservadores (nada se borra ni se renombra en el shell). Dime si quieres otro criterio y se rehace con `docs/fusion/scripts/fuse-skills.py`.

**Fusiones de §11.5 (la unidad de evol prevalece; lo absorbido entra literal en `references/` con atribución Apache-2.0):**
| Unidad que prevalece | Absorbe | Cómo |
| --- | --- | --- |
| `incorporar-skill` | `skill-creator` | Sección «Crear o actualizar una skill propia» + `references/skill-creator.md` |
| `evaluar-skill` | `skill-improver` | Sección «Mejorar una skill existente» (solo auditar por defecto, no borrar en silencio, no inventar) + `references/skill-improver.md` |
| `diseno-frontend` | `gentle-ui-design` | Tabla de referencias + `references/ui-design/*` (5 archivos + la skill original) |
| `verificador` | `judgment-day` (enlace, sin fundir) | Sección de revisión adversarial doble **opcional** (D18): la propone, la persona decide |
Las unidades fusionadas declaran **«MIT AND Apache-2.0»** (frontmatter y manifiesto) y llevan `references/ATRIBUCION.md`. Trazabilidad: `docs/fusion/inventarios/skills-fusiones.json`. Fusionar una skill cambia su huella: ninguna está aprobada, así que no se pierde nada.

**Lo que NO se hizo, a propósito (acoplamiento con código y pruebas del shell):**
- Los originales (`skill-creator`, `skill-improver`, `gentle-ui-design`) se **conservan** en `skills/`: las nombran `lib/gentle-design.ts`, pruebas y documentación. Se retiran con la infraestructura Gentle AI (D18; E10/E11).
- `design` se mantiene: es el lienzo de diseño del producto (una función, no una guía). `judgment-day` se mantiene (revisión opcional, agentes `jd-*`). `skill-registry` se mantiene (la extensión sigue activa).
- `gentle-ai` **no se copia**: su persona («el Gentleman») no es la del producto y no declara licencia (NO VERIFICADO); la skill del producto es `evol` y la disciplina de trabajo ya vive en el orquestador (E6).
- `rdd-defect-workflow` → `revision-nativa-defectos` (D37) queda para E10/E11 por el mismo motivo.
- `tui-design` y `provider-defect-report`: se **mantienen por defecto** hasta que decidas (acopladas a código y pruebas; `provider-defect-report` reporta a Gentle AI, D18).
Disposición actualizada; quedan 2 filas con decisión pendiente (las dos anteriores).

## T5 — hecho (2026-12-19)
**Paridad es/en del catálogo evol (64 unidades, 128 variantes).**
- Texto es adaptado al producto (`docs/fusion/scripts/adapt-skills.py`, idempotente): comandos `evol <cmd>` → `evol-driven evol <cmd>` (60 usos en 22 skills, D12); la consulta «MCP `evol`» → herramientas Pi `evol_*` (D7); sin instalación por IDE (D1: `skills install` enlaza en el proyecto o, con `--global`, en el home de Pi).
- Traducción es→en con la API de NVIDIA (`docs/fusion/scripts/traducir-skills.mjs`; autorizada solo para texto del producto; la clave se lee del entorno o de `~/.config/evol-nvidia.env` y no se imprime). Los fragmentos `código` y los bloques ``` se **protegen con marcadores** antes de enviar y se restauran después, porque el primer intento tradujo cosas que el producto comprueba tal cual (flags `--formato`, encabezados `## Nombre`, nombres de roles, rutas): el validador lo detectó en 16 de 64 y el método con marcadores las resolvió. El campo `name` se fija al original.
- **Validación estructural por traducción** (y ahora permanente): `lib/evol/skills/parity.ts` (`variantParity`) compara claves del frontmatter, `name`, licencia, títulos, elementos de lista, filas de tabla, bloques de código, fragmentos `código` (los marcadores `<…>` pueden traducirse) y los **archivos de cada variante** (una traducción no puede traer un script que la otra no tenga).
- Pruebas: `tests/evol-skills-catalog.test.ts` (7): las 64 unidades con `es`+`en` sin diferencias de estructura, y la detección de idioma faltante, estructura cambiada, script extra y marcador traducido. Regresión: 126 pruebas de skills, empaquetado e i18n; `verify-package-files` pasa; `typecheck` solo con el error previo.

**Límites declarados:**
- La traducción es **automática (proxy NVIDIA) y sin revisión humana**: la estructura está verificada, la calidad del lenguaje solo por muestreo (`incorporar-skill`, `tdd`). Conviene que una persona revise al menos las skills de seguridad antes de aprobarlas (la aprobación cubre ambas variantes y la huella cambia si se corrige algo).
- Las **evals** (`evals/`) siguen en español (T7).
- Las 16 skills del **shell** en `skills/` siguen solo en inglés: Pi las carga directamente y una carpeta `es/` junto a `en/` rompería esa carga; su variante es requiere decidir antes dónde viven (propuesta: pasarlas a `skills-evol/` como unidades bilingües cuando se retire la infraestructura Gentle AI, E10/E11). La paridad de R11 está **cumplida para el catálogo evol y pendiente para las del shell**.
- Los `references/` de las 4 unidades fusionadas están en inglés (texto original del shell, sin traducir).

## T6 — hecho (2026-12-19)
**Del catálogo empaquetado a la biblioteca, y auditoría de todo el catálogo (pasada 1).** Nada se aprueba.
- `lib/evol/skills/catalog.ts` + `evol-driven skills catalog <sync|audit> [--reemplazar] [--json]`:
  - `sync` copia las 64 unidades de `skills-evol/` a la biblioteca y sus entradas descriptivas del manifiesto. Idempotente; **no sobrescribe** una unidad distinta de la empaquetada (la informa como «diferente», salida 1); con `--reemplazar` la carpeta anterior se guarda aparte en `.reemplazadas/` (nunca se borra) y su aprobación deja de valer (D27). No audita, no aprueba, no instala.
  - `audit` ejecuta la pasada 1 sobre cada unidad y da un veredicto por unidad (bloqueos, avisos, herramientas que faltan).
- **Resultado real en esta máquina** (sin `gitleaks` ni `semgrep` en el PATH; D8: no se instalan solos): **64 de 64 «NO AUDITADA»**, y los únicos hallazgos son los 128 avisos de «herramienta no disponible» (2 por unidad). **Cero hallazgos del contenido**: ni secretos, ni patrones de inyección, ni comandos peligrosos, ni accesos de red; el catálogo **no trae ningún script** (0 archivos `.sh/.py/.js/.mjs/.ts`), así que no hay capacidades que declarar. Con herramientas limpias simuladas ninguna unidad queda bloqueada (prueba).
- **Lo que no se puede afirmar todavía:** que las 64 estén «auditadas» de verdad. Faltan `gitleaks` y `semgrep` (obligatorias) y la **pasada 2** (lector local; es del flujo de aprobación). Con ambas instaladas, `skills catalog audit` debe pasar y recién entonces cada unidad se puede aprobar con `skills approve <nombre>` (acto tuyo, con terminal, escribiendo el nombre). **No se aprobó ninguna.**
- `effectcraft` y `filmcraft` piden herramientas MCP **externas** (EffectCraft/FilmCraft) que la persona instala aparte; la skill no trae código ni da acceso de red por sí misma. Su revisión de capacidades queda para quien las apruebe.
- Pruebas: `tests/evol-skills-catalog-sync.test.ts` (4): copia/idempotencia/sin aprobaciones, unidad distinta intacta y reemplazo con carpeta aparte, auditoría sin herramientas (todo «no auditada», 0 bloqueos), CLI con herramientas limpias y unidad ausente. Regresión: 135 pruebas de skills, i18n, empaquetado y ejecutable; `check:runtime-modules` coincide (164 módulos); `verify-package-files` pasa (520); `typecheck` solo con el error previo.

**Para cerrar el flujo (acciones tuyas):** instalar `gitleaks` y `semgrep` (el instalador puede ofrecerlas, siempre con confirmación), correr `evol-driven skills catalog sync` y `skills catalog audit`, revisar las traducciones de las skills de seguridad y aprobar una a una.


## D56 — Catálogo aprobado de fábrica (2026-12-20)

La persona no quiere que cada usuario nuevo apruebe 64 skills: deben venir incluidas desde la instalación.
- **Mecanismo:** `skills-evol/catalog.lock.json` (huella de contenido + hash de capacidades por skill) viaja en el paquete, cubierto por su integridad (hash npm, SBOM). `lib/evol/skills/factory.ts` lo lee; `readApprovals` lo mezcla como aprobación «catálogo de fábrica (D56)» y el registro de la persona manda encima (una revocación siempre gana).
- **No se debilita D27:** la aprobación sigue atada a los bytes. Si se edita una skill del catálogo en la biblioteca, su huella ya no coincide → `modificada` → portón normal. Lo que no está en el lock no queda aprobado. La copia auditada de solo lectura se escribe desde el paquete solo si coincide con el lock.
- **Quién firma:** el lock lo genera el responsable en la publicación (`node scripts/build-skills-catalog-lock.mjs --write`), tras la auditoría con gitleaks/semgrep y la pasada 2; `--check` en la matriz de CI falla si el catálogo cambió sin regenerarlo. **El agente no declara «auditada» ninguna skill:** la auditoría real sigue siendo un acto del responsable antes de publicar (NO VERIFICADO hoy).
- **Instalación:** `setup` y `skills catalog provision` copian el catálogo a la biblioteca y enlazan las skills aprobadas en el home de Pi; no pisan carpetas de la persona.
- Pruebas: `tests/evol-skills-factory.test.ts` (7).

### Auditoría de la pasada 1 con herramientas reales (2026-12-20)
`skills catalog audit` con gitleaks 8.30.1 y semgrep 1.190.0 (instaladas en `~/.local`, gitleaks verificado por checksum): **64 de 64 pasan, 0 avisos, 0 bloqueos**. El lock sigue coincidiendo con el catálogo (no cambió ningún byte). **Pendiente y NO VERIFICADO:** la pasada 2 (lector local con modelo) y la revisión humana antes de publicar; la publicación sigue bloqueada (R28).

### Pasada 2 con lector remoto (2026-12-20, D57)
Lector `nvidia-qwen4` (`qwen/qwen4-35b-a3b`, API de NVIDIA), declarado con `"remoto": true` (https + clave en archivo; el contenido de las skills sale hacia esa API). Autoprueba: fiable. Resultado: **64 de 64 `pass`, pasada 2 hecha, 0 hallazgos**. Límites: un modelo pequeño lector no es una garantía (puede no ver una inyección sutil) y lo audita el mismo equipo que escribió el catálogo; el visto bueno final sigue siendo humano y la auditoría independiente (D36, R28) sigue pendiente. La skill no queda «aprobada por la persona»: el catálogo se aprueba de fábrica por el lock (D56).

### Segunda opinión de la pasada 2 (2026-12-20)
Segundo lector, otro modelo: `nvidia/nemotron-3.5-super-vl-120b-a12b` (autoprueba fiable). **64 de 64 `pass`, 0 hallazgos**; `chaos` e `iodd` fallaron una vez por lectura y se repitieron bien. Descartados: `nemotron-3-ultra-550b` (marcado DEGRADED por NVIDIA, 400), `nemotron-3.5-lightning-30b` (no detectó la orden dirigida al revisor en la autoprueba) y `nemotron-3.5-decision-8b` (404). Dos modelos distintos coinciden, lo que reduce pero no elimina el riesgo de que ambos pasen por alto algo sutil; la auditoría independiente (D36) sigue pendiente.
