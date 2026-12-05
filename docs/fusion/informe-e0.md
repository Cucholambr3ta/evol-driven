```text
ETAPA: E0 — Preparación y gobierno
ESTADO: Entregables completos para revisión; spike S6/S7 y A6 (CI de 3 SO) con trabajo restante declarado. NO cerrada.
OBJETIVO: Línea base reproducible, inventarios, riesgos, trazabilidad inicial, spikes S1–S10, topes de prompt y
  estimación; cerrar decisiones (D22–D51).
REQUISITOS: Trabaja sobre R5, R6, R14, R17–R19, R21, R24 (evidencia previa; ninguno queda cumplido por E0).
ARCHIVOS MODIFICADOS:
  Fuera del repo de destino: CLAUDE.md (D9–D51), archivo/ (v1 y auditoría HTML).
  evol-driven (rama local integracion/fusion, sin commits): docs/fusion/** (solo archivos nuevos). Origen: sin cambios
  (git limpio; hash de árbol 7eb39ffe… idéntico antes y después).
DECISIONES APLICADAS: D22–D36 (aprobadas), D37–D49 (P2–P13), D50 (topes de prompt), D51 (project_name Engram).
PRUEBAS EJECUTADAS:
  Destino (Node 24.20.0, pnpm 11.1.1): typecheck OK; check:runtime-modules OK; pnpm test OK (343 s, 0 fallos) en la ruta
  nueva. Primera pasada en la ruta antigua: 4 fallos por el espacio en la ruta (RN13), resueltos al renombrar la raíz.
  Origen (clon HEAD): npm ci OK; npm run ci FALLA 27/1419 (syft ausente, Graphviz ausente, npm 11.19 EALLOWSCRIPTS): sin
  defectos del núcleo portable. v0.5.0: compilado y usado en S8; su suite completa NO se ejecutó.
  Spikes: S1 OK; S2 OK (sin ejecutar subagente); S3 OK; S5 parcial (un caso sin verificar); S6 14/14 en Linux; S7 solo
  diseño; S8 OK y demuestra que el truncamiento no se detecta; S9 colisión demostrada + mitigación; S10 parcial.
EVIDENCIAS: docs/fusion/linea-base.md, inventarios/*, medidas/*, spikes/S*.md y scripts, riesgos.md, trazabilidad.md,
  privacidad.md, etapas/plan-estimado.md. Logs en inventarios/log-*.txt. Laboratorio: /mnt/evol-lab/evol-driven-e0/.
RIESGOS: Ver riesgos.md. Abiertos relevantes: R-INT-2 (truncamiento, confirmado), R-MEM-2 (colisión, mitigada por D51 sin
  implementar), R-TEC-1 (0 B de margen en el prompt en inglés), RN8 (publish.yml), R25 sin decisión asociada.
BLOQUEOS: Ninguno para cerrar E0. Para E0-S: lanzador de Pi dentro del sandbox, TTY del controlador, anclaje (S7).
  Huecos de trazabilidad: R25 sin decisión; R1, R2, R3, R5, R7, R14, R15, R16, R24, R27 sin caso crítico T01–T30
  (necesitan pruebas de etapa definidas).
REVERSIÓN: Borrar la rama integracion/fusion y docs/fusion (sin commits); borrar node_modules del destino; borrar
  ~/.local/opt/evol-e0/ y /mnt/evol-lab/evol-driven-e0/ (detener antes la Engram aislada: engram stop con su HOME);
  mover archivo/* a la raíz y revertir CLAUDE.md (D9–D51).
PRÓXIMO PASO: Revisión humana de E0. Si se aprueba: autorizar A6 (push de rama para CI de 3 SO) y E0-S; E1 y E3 pueden
  iniciar en paralelo (D45) con autorización propia.
APROBACIÓN HUMANA: PENDIENTE
```
