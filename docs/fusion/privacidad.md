# Política de retención (propuesta de E0; D49 aprobada)

| Dato | Retención | Dónde | Nota |
|---|---|---|---|
| Logs locales de diagnóstico (sin contenido sensible) | **30 días** | `~/.local/state/evol-driven/` (fuera del workspace) | Rotación al arrancar; sin claves, tokens ni contenido de memoria |
| Artefactos de CI | **90 días** | Proveedor de CI | Sin secretos; SBOM y logs de pruebas |
| `.evol/journal.jsonl`, `gate-log.jsonl`, `state.json` | Vida del proyecto | Workspace (protegido) | Evidencia; no se purga automáticamente |
| Claves del gate | Vida del proyecto | Fuera del workspace y del sandbox | Nunca en logs, memoria ni informes |
| Memoria Engram | La del usuario en Engram | Servidor Engram | Redacción de `<private>` y credenciales antes de guardar (S9: pendiente de medir qué queda en claro) |
Pendiente de implementación y prueba: R20 (E5/E10), T18.
