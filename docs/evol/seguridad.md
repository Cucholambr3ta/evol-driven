# Seguridad, privacidad, compatibilidad y recuperación

[English](seguridad.en.md) · **Español**

Resumen para personas usuarias. El diseño y la evidencia están en `docs/fusion/e0s/` y en los informes de etapa.

## Modelo de amenazas

El agente (y cualquier extensión o skill que corra en su proceso) puede ejecutar `bash`, escribir el código, lanzar
procesos hijos y seguir instrucciones hostiles. **Todo control dentro del proceso del agente es complementario, no una
frontera** (D22). Solo una persona aprueba, en la terminal real del anfitrión. Otros procesos de la misma cuenta de usuario
quedan fuera del modelo (D41).

## Modo protegido

- **Linux (único en 0.1.0, D38):** el agente corre en un sandbox del SO (bubblewrap) y un controlador fuera del sandbox
  custodia la clave del gate, el gate-log y el ancla. Dentro del sandbox, `.evol/`, `evol.config.json` y `.pi/` son de solo
  lectura y no hay clave ni terminal del anfitrión. El canal del agente solo contesta `status` y `verify`.
- **macOS y Windows (D39):** funciona lo no agéntico (`status`, `verify`, informes, `doctor`); los ciclos agénticos
  protegidos se niegan con un mensaje claro (fallo cerrado).
- **Sin user namespaces (D54):** fallo cerrado, sin modo degradado; `doctor` lo detecta y explica cómo habilitarlo.
- **Límites declarados (D52):** el sandbox comparte la red del anfitrión (internet y el Engram local); el filtrado de red
  no existe. La separación de proyectos en Engram es por nombre, no por permiso (D51). Un kernel o bubblewrap vulnerables
  anulan la garantía. NO VERIFICADO aquí: sandbox con proveedor real, subagentes dentro del sandbox y WSL/contenedores.

## El gate

La aprobación se firma con HMAC sobre el hash de los artefactos, encadenada en `.evol/gate-log.jsonl`, desde una terminal
interactiva y escribiendo el nombre de la fase. No existe `--yes` ni aprobación desde el agente. Desactivar una disciplina o
un agente obligatorio también es un acto humano registrado (D43). `verify` bloquea si falta un agente obligatorio.

## Privacidad y datos

- **Local primero:** el estado vive en `.evol/` y en el almacén del controlador; el grafo de código no sale a la memoria.
- **Engram** recibe una proyección del journal con topics `evol/…`; el proyecto se identifica con `evol-<projectId>`
  (UUID de `state.json`, sin nombres ni rutas) en `.engram/config.json` (D51).
- **Red:** solo la que configuras (proveedor del modelo, Engram en loopback, y el lector de la auditoría de skills hacia el
  endpoint que indiques). Las herramientas externas (gitleaks, semgrep, etc.) son opcionales y nunca se instalan solas (D8).
- **Retención (D49):** 30 días para logs locales y 90 para artefactos de CI. NO VERIFICADO: la rotación automática de logs
  no está comprobada de extremo a extremo.

## Compatibilidad con proyectos evol 0.5

Un proyecto de evol 0.5 se retoma sin reescribirlo: se leen `state.json`, ciclos, `journal.jsonl`, `checkpoint.md` y el
gate-log original (la cadena verifica y la siguiente aprobación se encadena sin tocar las líneas previas). Se reconocen los
alias `ODD_API`/`ODD_OBS` y `memory.wing`. Probado con un proyecto reconstruido y el gate-log real de evol 0.5.0.

## Recuperación

| Qué se pierde | Cómo se recupera |
| --- | --- |
| Clave del gate | `evol-driven restore-key <archivo>` desde la copia de `backup-key` (cifrada, solo en terminal interactiva) |
| Línea dañada del journal | el journal tolera líneas a medio escribir; el resto se lee |
| Instalación a medias | `evol-driven setup` es idempotente y retoma el progreso (registro `evol-driven-setup.log.jsonl`) |
| `state.json` o configuración | no hay comando de restauración: se apoyan en git. Sin copia de la clave, un proyecto no puede aprobar |

Para verificar la instalación: `evol-driven doctor` (solo lectura; `--json` para máquinas).
