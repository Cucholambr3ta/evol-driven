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

## Tokens por idioma (E6, 2026-12-19) — PROXY, no Claude
Método: `docs/fusion/scripts/medir-tokens.mjs` (opcional, no forma parte del paquete, D8). Renderiza el núcleo publicado en cada idioma
(`assets/orchestrator.md` y `assets/orchestrator.es.md`, modo orgánico, ruta de assets normalizada) y las declaraciones de herramientas del test de
presupuesto, y pide a la API de NVIDIA (`integrate.api.nvidia.com`, modelo `nvidia/nemotron-3.5-lightning-30b-a3b`, `max_tokens: 1`) el
`prompt_tokens`. Se resta el sobrecoste fijo de la plantilla de chat (16 tokens, medido con un mensaje de 1 carácter). Tres lecturas por texto, idénticas.
Se envió a NVIDIA solo texto del producto, con autorización de la persona (2026-12-19).

| Texto | Bytes | Tokens (proxy NVIDIA) |
| --- | --- | --- |
| Núcleo en | 9.232 | 2.014 |
| Núcleo es | 10.872 | 2.583 |
| Declaraciones de herramientas (comunes) | 7.625 | 1.765 |
| Núcleo + declaraciones en | 16.857 | 3.779 |
| Núcleo + declaraciones es | 18.497 | 4.348 |

Razón es/en del núcleo: **1,283 en tokens** frente a 1,178 en bytes. Es decir, en este tokenizador el español cuesta ~28 % más tokens que el inglés
(~18 % más bytes), más de lo que sugerían los bytes.

Límites (declarados): (1) el tokenizador es el de un modelo NVIDIA, **no el de Claude**; los números absolutos y la razón pueden diferir con Claude;
(2) las declaraciones se suman al núcleo por separado, no se midieron juntas; (3) no se fija ningún tope en tokens: D50 sigue en bytes. Lo que sí queda
medido es la dirección y el orden de magnitud (el español cuesta claramente más que el inglés), lo que respalda tener topes por idioma. El recuento exacto
con Claude sigue **NO VERIFICADO** (haría falta `count_tokens` de Anthropic o un tokenizador de Claude).
