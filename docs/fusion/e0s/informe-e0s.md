```text
ETAPA: E0-S — Gate de viabilidad de seguridad
ESTADO: Entregables completos para revisión; prototipo 9/9 en Linux; macOS/Windows solo fallo cerrado (CI pendiente de resultado).
OBJETIVO: Demostrar que un agente restringido no accede a claves ni al estado protegido y que la persona puede aprobar.
REQUISITOS: R6, R17, R18 (evidencia de viabilidad, no cumplimiento final).
ARCHIVOS MODIFICADOS: docs/fusion/e0s/** (nuevos). Sin cambios de código de producto.
DECISIONES APLICADAS: D22–D25, D34, D38–D43, D51.
PRUEBAS EJECUTADAS: docs/fusion/e0s/prototipo/prototipo.test.mjs → 9 pass / 0 fail (T01/T10, T05, T06, T07, T08, T09, T02/T03/T04,
  T02/T30, CLI sin TTY). Flujo humano con pty real. Pi + gentle-engram + mem_save dentro del sandbox. Node 24.20.0, bwrap 0.13.1.
EVIDENCIAS: e0s/diseno-e0s.md, e0s/prototipo/*, spikes/S5–S8.
RIESGOS: Ver diseno-e0s.md §8 (red compartida, userns, respaldo del controlador, subagentes sin probar).
BLOQUEOS: Ninguno para la viabilidad. Para E4a: política de respaldo del controlador y `next`/anulación.
REVERSIÓN: Borrar docs/fusion/e0s y /mnt/evol-lab/evol-driven-e0/e0s-* ; el prototipo no toca el sistema.
PRÓXIMO PASO: Revisión de la arquitectura por la persona; luego autorizar E1 y E3 (paralelo, D45) y E4a.
APROBACIÓN HUMANA: PENDIENTE
```
