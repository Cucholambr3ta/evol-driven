# E5 — Verificación en entorno real (S1 repetido)

Fecha: 2026-12-06 · Entorno: laboratorio `/mnt/evol-lab/evol-driven-e0/e5/`, `gentle-engram` 0.8.0 (copiado fuera de
`node_modules` porque Node no hace type stripping allí), Engram aislada en `127.0.0.1:7447`, Pi SDK con
`ENGRAM_BIN=/bin/false` y `ENGRAM_URL` de la instancia aislada.

**Procedimiento:** `docs/fusion/spikes/e5/e5-harness.ts` crea dos eventos (`aprobacion`, refs distintas), abre una
sesión Pi con las herramientas `evol_memoria_*`, `mem_save` y `mem_search`, y ejecuta sincronizar (dos veces),
confirmar (id real e id inexistente) y estado.

**Resultados observados**
1. Primera ejecución: ambos eventos quedaron con `remote: 4` → *upsert* por `topic_key` compartido; `confirmar` del
   primero devolvió `not-found`. Defecto real, no visible con fakes.
2. Tras dar a cada evento su propia clave y buscar por marcador: ids remotos distintos (5/6, luego 7/8), estado
   `confirmado`, sin `duplicates`; segunda sincronización sin nada que enviar; `confirmar` real → `confirmed:true`;
   id inexistente → `unknown-event`.
3. `mem_save` → `{"id":N,"status":"saved"}`. `mem_search` exige `project`; devuelve lista JSON con `id` y `content`.
4. El acuse viene de `tool_execution_end` con `isError:false`, no de texto del modelo.

**Límites:** una sola máquina, una sola sesión, Engram local sin caídas inducidas. Los datos de la instancia aislada
no pertenecen a la memoria real de la persona.
