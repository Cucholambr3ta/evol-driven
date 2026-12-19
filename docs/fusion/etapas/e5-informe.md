# E5 — Memoria Engram: informe

Fecha: 2026-12-06 · Rama: `fusion/e5-engram` · Requisitos: R7, R19, R20

```text
ETAPA: E5 — Memoria Engram
ESTADO: Implementada y verificada contra gentle-engram 0.8.0 y una Engram aislada; cierre aprobado (2026-12-19)
OBJETIVO: Proyectar el journal local a Engram con estados de espejo, reintentos, reconciliación y redacción,
  sin cliente propio de Engram (CLAUDE.md §4) y sin que la memoria pueda aprobar ni avanzar nada (D22).
REQUISITOS: R7, R19, R20 · DECISIONES: D11, D26, D29, D51
```

## ARCHIVOS MODIFICADOS
- `lib/evol/memory/event.ts` (eventos con esquema v1, topics `evol/…`, marcador, redacción), `store.ts` (cola
  append-only y estado del espejo atómico), `sync.ts` (envío, reconciliación, confirmación, estado, lectura
  heredada `odd/<feature>/tasks`), `project.ts` (D51: `.engram/config.json` con `evol-<projectId>`), `tools.ts`
  (adaptador Pi sobre `ctx.executeTool("mem_save"/"mem_search")` y las herramientas `evol_memoria_estado`,
  `evol_memoria_sincronizar`, `evol_memoria_confirmar`).
- `lib/evol/events.ts`: el registrador proyecta `approved`, `phase-completed`, `done`, `lesson`, `decision`.
- `lib/evol/cli.ts`: subcomando `memoria` (solo lectura; informa que la búsqueda se hace en sesión) y comprobación
  del proyecto de Engram en `doctor`. Catálogos es/en, runtime generado, `verify-package-files`.
- `bin/gentle-shell.mjs`: `memoria` entra en el despacho de subcomandos de `evol-driven`.
- `tests/evol-memory.test.ts` (16 pruebas), `tests/evol-cli-bin.test.ts` (+1, ejecutable real), `docs/fusion/spikes/e5/` (arnés y nota).

## DECISIONES APLICADAS
- **Journal local = fuente de verdad; Engram = proyección** (D26). El estado `confirmado` solo lo da un acuse del
  runtime (`isError:false` + id) o una lectura de reconciliación que encuentra el marcador del evento; nunca una
  frase del modelo (`evol_memoria_confirmar` busca en Engram, no acepta afirmaciones).
- **Sin pérdida silenciosa ni duplicados:** el evento pasa a «enviado no verificado» **antes** de guardar; si se
  pierde el acuse o el estado local, se busca el marcador antes de reenviar.
- **Fallo no bloqueante:** si Engram cae, se conserva lo local, se detiene el envío en el primer fallo y el
  pipeline sigue. Rechazos no reintentables y agotar 5 intentos pasan a «error bloqueante».
- **Privacidad (D29):** se descartan claves restringidas (`password`, `token`, `apiKey`, `hmac`…) y se redactan
  secretos en cadenas (claves GitHub, `sk-`, AWS, Slack, Bearer, bloques de clave privada) en el payload y otra vez
  en la observación. La clave HMAC nunca entra en el payload.
- **Aislamiento (D51):** cada evento lleva su proyecto; la reconciliación solo reconoce observaciones del mismo
  proyecto. Límite documentado: la separación es por nombre, no por permiso (D41).

## PRUEBAS EJECUTADAS
- `tests/evol-memory.test.ts`: 16 de 16; `tests/evol-cli-bin.test.ts`: 3 de 3. `check-types`: 0 diagnósticos;
  `check:runtime-modules` y `verify-package-files` pasan. Suite completa: ver §Resultado (abajo).
- **Prueba en entorno real** (`docs/fusion/spikes/e5/e5-harness.ts` + `S1-real.md`): sesión Pi real (SDK) con
  `gentle-engram` 0.8.0 y Engram aislada (127.0.0.1:7447, nunca `~/.engram` ni 7437). Las herramientas
  `evol_memoria_*` llaman a `mem_save`/`mem_search` reales vía `ctx.executeTool`; el espejo termina `confirmado` con
  ids remotos distintos y sin duplicados; `confirmar` con un id inexistente responde `unknown-event`.
- Cubre: sincronización normal, reintento tras caída, acuse perdido, caída entre guardado y acuse con estado local
  perdido, duplicados, reconciliación sin Engram, rechazo bloqueante, confirmación que no confía en el modelo,
  aislamiento entre proyectos, redacción, registrador que nunca rompe el acto, memoria heredada, proyecto de Engram.

## RESULTADO
`pnpm test` (3 etapas): **12.107 pruebas, 12.000 pasan, 0 fallos** (el resto se omite por entorno); unit-tests,
provider-contract y runtime-harness en PASS.

## RIESGOS Y LIMITACIONES (honestos)
- **Hallazgo real corregido:** Engram hace *upsert* por `(project, topic_key)`. Con un topic por tipo
  (`evol/aprobacion`), dos eventos distintos se colapsaban en una sola observación y el primero se perdía. Ahora cada
  evento tiene su propia clave (`evol/<tipo>/<id-del-evento>`; `evol/feature/<feature>/<id>`) y la reconciliación
  busca por el marcador `evol-event: <id>`. Los fakes de las pruebas unitarias no podían detectarlo; lo detectó el
  entorno real. D11 queda matizada: los topics `evol/<tipo>` son prefijo, no clave única.
- **Formato real verificado:** `mem_save` devuelve `{id, status:"saved"}`; `mem_search` devuelve una lista JSON con
  `id`, `content`, etc., y la misma observación puede aparecer dos veces en el resultado (texto y `details`): el
  analizador deduplica por id (prueba propia). El parámetro `project` de `mem_search` es obligatorio.
- **No verificado:** comportamiento ante Engram caído a mitad de sesión con `gentle-engram` real (solo con fakes);
  la separación entre proyectos con el mismo nombre se midió en S9 (E0), no se repitió aquí.
- `executeTool` solo existe dentro de una herramienta (hallazgo de S1): el envío lo dispara una herramienta
  (`evol_memoria_sincronizar`), invocada por el agente. **Qué la dispara de forma automática** (p. ej. un turno
  gobernado al cerrar fase) se define con el flujo en E6/E7; hasta entonces es manual o por el agente.
- Los comandos `/evol-memoria` y el registro de las herramientas en Pi pertenecen a la extensión (E7); aquí queda
  el núcleo y las definiciones de herramientas probadas con un contexto simulado.
- Conservación de `lecciones.md`: ya la maneja `lessons.ts`; el tipo `leccion` se proyecta cuando el flujo emita
  el evento `lesson` (E6).

## REVERSIÓN
Descartar la rama; aditivo salvo `events.ts`, `cli.ts` y los scripts de empaquetado.

APROBACIÓN HUMANA: CONCEDIDA el 2026-12-19 (cierre aprobado sobre la integración `fusion/integracion-e4-e6`).
