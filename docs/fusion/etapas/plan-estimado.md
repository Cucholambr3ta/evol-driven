# Estimación refinada tras E0 (persona-día; ingeniero + agente)

| Etapa | Antes | Ahora | Cambio | Motivo |
|---|---|---|---|---|
| E0 | 4–6 | ~3 consumidos + cierre | — | Spikes ágiles; faltan solo revisión y A6 |
| E0-S | 6–10 | 6–9 | −1 | S6 ya probó la frontera; falta lanzador real, anclaje, TTY del controlador, Pi dentro del sandbox |
| E1 | 3–5 | 3–5 | = | + fijar Node, neutralizar publish.yml |
| E2 | 5–8 | 5–8 | = | Acoplamiento con gentle-ai inventariado |
| E3 | 4–6 | 5–7 | +1 | Topes por idioma (D50), tokenizador, adaptar tests de presupuesto |
| E4a | 12–18 | 12–18 | = | S8 simplifica compatibilidad; anclaje y bloqueo son nuevos |
| E4b | 4–6 | 4–6 | = | |
| E4c | 6–9 | 6–9 | = | Graphviz opcional |
| E4d | 6–9 | 6–9 | = | |
| E5 | 5–8 | 6–9 | +1 | Sincronización desde herramienta (S1) y `.engram/config.json` (D51) |
| E6 | 8–12 | 9–13 | +1 | 0 B de margen en el núcleo en inglés |
| E7 | 8–12 | 8–12 | = | |
| E8 | 6–10 | 6–10 | = | S2 viable |
| E9 | 12–20 | 12–20 | = | |
| E10 | 5–8 | 6–9 | +1 | Plantilla `evol new` incompatible con npm 11.19 |
| E11 | 6–10 | 6–10 | = | |
| **Total** | 100–157 | **104–161** | +4 | |

Ruta crítica: E0 → E0-S → E4a → E6 → E7 → E8/E9 → E10 → E11 (E1 y E3 en paralelo con E0-S, D45).
