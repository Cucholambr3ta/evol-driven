# E0-S — Gate de viabilidad de seguridad: diseño y resultados

Estado: prototipo demostrado en Linux (9/9 pruebas, `prototipo/prototipo.test.mjs`). **No es código de producto.**
Autorización: E0-S aprobada por la persona el 2026-12-05. Aprobación de la arquitectura: **PENDIENTE**.

## 1. Modelo de amenazas
| Actor | Capacidad asumida | Fuera de alcance |
|---|---|---|
| Agente LLM (o un proceso suyo) | Ejecuta `bash`, escribe el código del proyecto, lee el workspace, crea pty, lanza hijos, sigue instrucciones de memoria/skills hostiles | Vulnerabilidades del kernel/bwrap |
| Extensión o skill hostil | Misma capacidad que el agente (corre en su proceso Pi) | — |
| Persona | Única que aprueba, en la TTY del anfitrión | Ingeniería social sobre la persona |
| Otros procesos de la misma UID fuera de evol-driven | Podrían leer claves | **Límite documentado (D41)** |
Activos: clave HMAC, gate-log, ancla, `evol.config.json` (D43), `.pi/extensions`, definiciones de agentes generadas.
Amenazas principales: forjar o borrar aprobaciones, truncar/restaurar el log, alterar artefactos entre la evidencia y la firma,
desactivar controles por configuración, persistir una extensión maliciosa, simular una TTY.

## 2. Arquitectura (D22–D25, D34, D40)
```
 Anfitrión (fuera del sandbox)                     Sandbox bwrap (agente + Pi + extensiones + hijos)
 ┌──────────────────────────────┐                  ┌──────────────────────────────────────────┐
 │ Controlador                  │  socket UNIX     │ workspace: rw (código)                   │
 │  · claves   (estado/keys)    │◀─ solo lectura ──│   .evol/ , evol.config.json , .pi/ : ro │
 │  · anclas   (estado/anclas)  │   status|verify  │ HOME vacío (tmpfs); sin estado/ ni claves│
 │  · instantáneas, bloqueo     │                  │ sin TTY del anfitrión (--new-session)    │
 │ evol-driven approve|next     │                  └──────────────────────────────────────────┘
 │  (TTY real + escribir fase)  │
 └──────────────────────────────┘
```
- El agente **nunca** recibe una capacidad de aprobar o avanzar: el canal solo contesta `status`/`verify`; todo lo demás se rechaza.
- Toda escritura de estado protegido (gate-log, ancla, config protegida) la hace el controlador; en el sandbox esas rutas son solo lectura.
- Si el controlador no existe, el agente no tiene canal: fallo cerrado (T30).

## 3. Modelo de capacidades
| Capacidad | Agente (sandbox) | Controlador | Persona |
|---|---|---|---|
| Leer/escribir código del proyecto | sí | — | sí |
| Leer gate-log, `status`, `verify` | sí (ro) | sí | sí |
| Escribir gate-log / ancla / claves | **no** | sí | vía CLI |
| Aprobar (`approve`) / avanzar (`next`) | **no** | ejecuta | **sí, con TTY y escribiendo la fase** |
| Activar/desactivar disciplinas obligatorias (D43) | solo proponer | registra | sí |
| Crear `.pi/extensions` | no (ro) | — | sí |
| Red | solo la necesaria (modelo, Engram en loopback) | — | — |

## 4. Integridad persistente (S7 → resuelta en prototipo)
- Formato del gate-log: **sin cambios** (evol 0.5, D20); verificado por el verificador independiente de S8.
- **Ancla**: `{seq, hash, mac}` firmada con la clave, guardada por el controlador **fuera del workspace** (`anclas/<id>.json`). `verify`
  = cadena heredada **+** `log.seq_final ≥ ancla.seq` **y** `hash(log[ancla.seq]) = ancla.hash`. Truncado o log antiguo → BLOQUEO (T06, T07).
- **Bloqueo**: `O_EXCL` con reclamación de bloqueos huérfanos (PID muerto); 6 aprobaciones concurrentes → 6 entradas válidas (T08).
- **Orden de escritura y recuperación (T09)**: (1) intención `{seq,hash}` atómica → (2) append + fsync del log → (3) ancla atómica → borrar intención.
  Caída tras (1): se descarta; tras (2): `recover` completa el ancla. Verificado en ambos puntos.
- **Instantánea (TOCTOU)**: el controlador copia los artefactos a su directorio y firma el hash de la **copia**; la evidencia mostrada
  es la misma copia (T05).

## 5. Flujo de la persona y evidencia segura
`evol-driven approve <fase>` corre en la TTY del anfitrión: verifica la cadena y el ancla, hace la instantánea, **muestra la evidencia
(hashes de la copia)**, pide escribir el nombre de la fase y firma. Probado con un pty real (`script`): aprobado `seq=0`, `verify` ok.
Sin TTY: se rechaza (código 3). La TTY es **complementaria**: con `script` cualquiera fuera del sandbox puede fabricar un pty (S5); lo
que impide que el agente llegue al CLI, a la clave o al estado es el sandbox.

## 6. Matriz por sistema operativo (D38, D39)
| SO | Modo protegido | Qué se garantiza | Verificación |
|---|---|---|---|
| Linux | **sí** (bwrap + controlador) | Todo lo anterior | Prototipo 9/9; CI en Ubuntu |
| macOS | **no** en 0.1.0 | Fallo cerrado de los ciclos agénticos; lo no agéntico funciona | CI macOS (A6) |
| Windows | **no** en 0.1.0 | Ídem | CI Windows (A6) |
Detección: `doctor` debe comprobar `bwrap`, user namespaces sin privilegios y que `/proc/sys/kernel/unprivileged_userns_clone` (o equivalente) lo
permita; si falla → fallo cerrado, con mensaje i18n. WSL/contenedores: NO VERIFICADO (probar en E7/E10).

## 7. Resultados (observados)
| Criterio de «terminado» (plan §13 E0-S) | Resultado |
|---|---|
| Un agente restringido no accede a las claves ni modifica el estado protegido | **Cumple** (T02/T03/T04: 7 comprobaciones, incl. hijos) |
| Los procesos hijos heredan las restricciones | **Cumple** (hijo `cat` de la clave: bloqueado) |
| La persona puede ejecutar el flujo de autorización | **Cumple** en el prototipo (pty real) |
| Existe un mecanismo seguro para presentar evidencias | **Cumple** (copia del controlador, TOCTOU cerrado) |
| Se documentan las limitaciones reales | §8 |
| La persona aprueba la arquitectura | **PENDIENTE** |
Además: Pi 1.8.0 + gentle-engram + `mem_save` funcionan **dentro** del sandbox (con `--share-net` hacia Engram en loopback).

## 8. Limitaciones y trabajo pendiente (no se oculta nada)
1. Solo Linux; requiere user namespaces. 2. Con `--share-net` el agente alcanza cualquier servicio de loopback (p. ej. el Engram
compartido 7437) y la red externa: filtrado de red NO PROBADO. 3. La separación de proyectos en Engram es por nombre (D51), no por permiso.
4. El sandbox necesita `/etc/ssl/certs` para TLS real (Pi lo avisó): ajustar montajes. 5. NO PROBADO: sandbox con un proveedor real,
subagentes dentro del sandbox, `engram-guard`, sistemas con AppArmor que restrinjan userns, cgroups/tiempo (R25), `ptrace` entre procesos del
sandbox. 6. El prototipo no implementa `next`, `anulacion`/`--sin-interrogar`, rotación de claves ni respaldo del estado del controlador:
pérdida del directorio del controlador = proyecto sin clave (decidir política de respaldo en E4a). 7. La verificación de que quien responde a
la TTY no es hijo del agente se apoya solo en el sandbox. 8. Un kernel o bwrap vulnerables anulan la garantía.

## 9. Decisiones de la revisión (2026-12-05, persona)
- **D52** Red compartida documentada como límite en 0.1.0 (riesgo P1 abierto; filtrado al backlog).
- **D53** `evol-driven backup-key` con TTY, cifrado, en E4a.
- **D54** Sin userns: fallo cerrado, sin degradado.
Aprobación formal de la arquitectura: **PENDIENTE** (se pide al cerrar esta revisión).
