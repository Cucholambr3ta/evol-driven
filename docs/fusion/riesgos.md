# Registro de riesgos (E0, 2026-12-05)

Responsable de todos los P0/P1: **Responsable del proyecto (Cucholambr3ta)** (D48). P0 = detención inmediata;
P1 = bloquea el cierre de la etapa afectada; P2 = backlog aprobado. Probabilidad/impacto: A/M/B tras la
evidencia de E0. «Residual» es el riesgo que queda después del tratamiento previsto, no el actual.

| ID | Riesgo | Pri. | Prob. | Imp. | Disparador | Respuesta | Evidencia E0 | Residual |
|---|---|---|---|---|---|---|---|---|
| R-SEC-1 | Evasión del gate | P0 | A | A | Agente escribe estado/claves | Sandbox bwrap + controlador (D40) | S6: 14/14 | M: depende de kernel/userns |
| R-SEC-2 | Skill maliciosa | P0 | M | A | Skill sin auditar | Auditoría, hash y capacidades (D27) | — | M |
| R-SEC-3 | Pérdida de parches upstream | P1 | M | M | Fix en gentle-shell sin portar | Vigilancia manual (fork independiente D17) | — | M |
| R-SEC-4 | Prompt injection | P0 | A | A | Texto de memoria/skill/web | Autorización fuera del modelo (D35) | S1: acuse por runtime | M |
| R-SEC-5 | Exposición de credenciales | P0 | M | A | Clave en logs/memoria | Redacción, clave fuera del workspace (D41) | S6 | M |
| R-SEC-6 | Dependencia comprometida | P0/P1 | M | A | Paquete alterado | Pinning e integridad (D28); `gentle-engram` y Engram verificados por hash en E0 | S9/S10 | M |
| R-INT-1 | Corrupción del estado | P0 | M | A | Corte durante escritura | Escritura atómica y recuperación (D25) | S7 sin probar | M |
| R-INT-2 | Rollback/truncamiento del gate | P0 | A | A | Log recortado | Anclaje (D25, S7) | **S8: truncamiento NO detectado hoy** | M |
| R-INT-3 | Condición de carrera | P0 | M | A | Dos aprobaciones | Bloqueo (D25) | `appendFileSync` sin bloqueo | M |
| R-MEM-1 | Espejo Engram atrasado | P1 | M | M | Engram caído | Reconciliación desde journal (D26) | S1 | B |
| R-MEM-2 | Contaminación entre proyectos | P0 | **A (demostrada)** | A | Mismo nombre de carpeta | `project_name` único (D51) | **S9: colisión real y mitigación** | M: separación por nombre, no por permiso |
| R-TEC-1 | Crecimiento de prompts | P1 | A | M | Núcleo > tope | Carga diferida, topes por idioma (D50) | E0.5: 0 B de margen en en; es +18 % | M |
| R-TEC-2 | Cambios en Pi | P1 | M | A | Actualización de Pi | Versión exacta (D44), repetir S1/S3 | S1/S3 sobre Pi 1.8.0 | M |
| R-TEC-3 | Suite lenta | P2 | A | B | 343 s hoy | Concurrencia acotada | línea base | B |
| R-TEC-4 | Configuración de agentes frágil | P1 | M | M | Frontmatter inválido | Esquema y contratos | S2: valida modo y errores | B |
| R-TEC-5 | Binario no disponible | P2 | M | B | gentle-ai ausente | Degradación (R4) | — | B |
| R-TEC-6 | Diferencias multiplataforma | P1 | A | M | Windows/macOS | CI 3 SO (A6 pendiente); fallo cerrado (D39) | Rutas con espacio rompían 4 tests (RN13) | M |
| R-ALC-1 | Traducción extensa | P2 | A | M | ~80 skills | Lotes (E9) | 64 + 16 skills | M |
| R-LEG-1 | Licencias incompatibles | P1 | B | A | Skill de terceros | Inventario de licencias | origen 64 skills `UNLICENSED`; destino Apache/MIT; gentle-ai MIT | M |
| R-COMP-1 | Incompatibilidad con evol 0.5 | P1 | M | A | Cambio de formato | Fixtures v0.5 (S8) | S8 OK; e2e npm 11.19 falla (EALLOWSCRIPTS) | M |
| R-OPS-1 | Reversión incompleta | P1 | M | M | Fallo parcial | Recuperación por efecto (D32) | — | M |
| R-OPS-2 | Consumo no acotado | P1 | M | M | 35 agentes | Presupuestos (R25) | **R25 sin decisión asociada (hueco)** | M |

## Riesgos nuevos de la auditoría
| ID | Riesgo | Pri. | Estado tras E0 |
|---|---|---|---|
| RN1 | Controles dentro de Pi eludibles | P0 | Tratado por D40; S6 demuestra la frontera en Linux |
| RN2 | Modo protegido inviable en Windows | — | Resuelto por D38/D39 (Linux + fallo cerrado) |
| RN3 | Procesos de la misma UID | P1 | Límite documentado (D41) |
| RN4 | Brechas del gate heredado | P0 | Confirmado por S8 (truncamiento); a cerrar en E4a |
| RN5 | Toolchain distinta de CI | P1 | Node 24.20.0/pnpm 11.1.1 reproducidos; instalador fija Node 24.21.0 → unificar en E1/E11 |
| RN6 | Prompt al límite | P1 | Medido (E0.5), D50 |
| RN7 | Acoplamiento amplio con gentle-ai | P1 | Inventariado (`inventarios/usos-gentle-ai.json`); alcance de E2 |
| RN8 | `publish.yml` con OIDC | P1 | Pendiente de neutralizar en E1 (T28) |
| RN9 | Agente desactiva controles por config | P0 | D43; `evol.config.json` solo lectura en sandbox (S6) |
| RN10 | Ejecutar el origen lo modifica | P1 | Mitigado: clones en scratch; origen intacto |
| RN11 | Spike contamina la memoria real | P0 | Mitigado: Engram aislada en el laboratorio |
| RN12 | Planes duplicados | P2 | Resuelto (archivo/) |
| RN13 | Ruta con espacios rompe tests | P1 | Resuelto (raíz renombrada) |
| RN14 | `ENGRAM_STARTUP_POLICY=deny` desactiva todas las herramientas | P1 | Hallazgo S1: modelar «sin Engram» como servidor ausente |
| RN15 | `executeTool` solo dentro de herramientas | P1 | Hallazgo S1: la sincronización a Engram se lanza desde una herramienta |
| RN16 | Estado del `resources_discover` exige `bindExtensions` | P2 | Hallazgo S3 |
