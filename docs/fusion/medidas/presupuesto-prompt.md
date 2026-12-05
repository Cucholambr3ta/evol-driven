# E0.5 — Presupuesto de prompt (medido 2026-12-05)

Método: `docs/fusion/scripts/medir-prompt.ts` renderiza `renderOrchestratorPrompt(assets)` (el mismo
camino que `tests/orchestrator-prompt-budget.test.ts`); 3 repeticiones idénticas. La versión en español
es una traducción **solo para medir** (D46), guardada como `nucleo-orquestador.es-solo-medicion.md`;
no se usa en el producto.

| Medida | en (actual) | es (traducción de medición) | Δ |
| --- | --- | --- | --- |
| Bytes del núcleo | 9.232 | 10.896 | +1.664 (+18,0 %) |
| Tope actual del núcleo | 9.350 | — | es **excede en 1.546 B** |
| Caracteres | 9.196 | n/m | — |
| Núcleo + declaraciones (test) | 16.859 (tope 16.859; aprobado hasta 16.864) | ≈ 18.523 | excede |
| Tokens | NO VERIFICADO (sin tokenizador disponible en el entorno) | NO VERIFICADO | — |

Conclusiones:
1. El español cuesta ~18 % más bytes que el inglés en este núcleo. Un único tope en bytes no sirve para
   ambos idiomas (C6 confirmada).
2. Propuesta (requiere aprobación): topes por idioma, con es = en × 1,18 redondeado hacia arriba
   (núcleo es ≤ 11.050 B; núcleo + declaraciones es ≤ 19.900 B), y medir tokens con tokenizador real en E3.
3. Antes de añadir nada del flujo evol al núcleo hay 0 B de margen en inglés (16.859/16.859). R14 exige
   carga diferida: el contenido evol debe vivir en assets «lazy», no en el núcleo.

## Decisión
**Aprobada por la persona (2026-12-05), registrada como D50 en `CLAUDE.md`:** es núcleo ≤ 11.050 B y
núcleo + declaraciones ≤ 19.900 B; en sin cambios (9.350 B / 16.859 B).
