# Flujo de trabajo de evol-driven

[English](flujo.en.md) · **Español**

evol-driven fusiona el pipeline de fases con aprobación humana de *evol-driven-system* y el flujo ODD heredado (D3).
El agente trabaja, verifica y se detiene; **solo una persona aprueba y avanza**.

## Escalas

| Escala | Cuándo | Qué exige |
| --- | --- | --- |
| **encargo** | trabajo acotado y de bajo riesgo | resultado y verificación proporcional |
| **feature** | varias tareas, impacto relevante o continuidad entre sesiones | documento de trabajo y verificación |
| **ciclo** | trabajo de un proyecto evol con las seis fases | artefactos por fase, `verify` y gate humano |

El trabajo de alto riesgo (seguridad, integridad, privacidad, autorización, datos irreversibles) nunca es un encargo.
Ante la duda se elige la escala más conservadora y se consulta. Sin `evol.config.json` nunca hay ciclo.

## Fases del ciclo

`briefing → spec → plan → build → qa → retro`. Una fase avanza solo si verifican las disciplinas activas de cada módulo
**y** hay una aprobación humana vigente, firmada sobre el hash de los artefactos. Los marcadores `[[COMPLETAR]]` bloquean
la aprobación. Para el plan hace falta además una interrogación válida o un override humano firmado (`--sin-interrogar`,
con motivo de al menos 10 caracteres, registrado como anulación).

## Documento de trabajo

Un documento por trabajo: `.evol/trabajo/<id>.md`; `.evol/activo.json` indica el activo. Estados: `PENDIENTE`,
`AUTORIZADO`, `EN_EJECUCION`, `EN_VERIFICACION`, `BLOQUEADO`, `LISTO_PARA_APROBACION`, `APROBADO`, `CERRADO`; sin saltos.
Solo la persona lleva un trabajo a `AUTORIZADO` o `APROBADO`. Checkpoint y handoff son entradas del Log de ese documento
(no hay un segundo mecanismo); el `.evol/checkpoint.md` de la versión 0.5 se lee, nunca se modifica.

## Veredictos

- **PASS**: todo lo obligatorio se cumple.
- **WARN**: aviso no crítico, documentado con motivo y evidencia.
- **BLOCK**: falla un requisito obligatorio o el riesgo es inaceptable. Un WARN de `SecDD` o `PrivacyDD` pasa a BLOCK.

Al cerrar un trabajo el agente deja el documento en `LISTO_PARA_APROBACION` o `BLOQUEADO` y **se detiene**.

## Relación con ODD

La inferencia de fases ODD heredada convive con las fases evol (D55): la etiqueta de fase sigue saliendo de la actividad
de las herramientas, y las fases evol entran como alias de `gentle_odd_phase` (briefing→authorizing, spec→deciding,
plan→planning, build→implementing, qa→checking, retro→closing). Es una señal de interfaz, no la fuente de verdad.
Las disciplinas `ODD_API` y `ODD_OBS` de la versión 0.5 se conservan como alias de OAPIDD y OBSDD (D15).

## Memoria

La memoria es **Engram**, por la conexión que ya tenía el shell; no hay otro cliente. El journal local
(`.evol/journal.jsonl`) es la fuente de verdad y Engram una proyección reconciliable (D26); los topics llevan el prefijo
`evol/` (D11). Si Engram no está disponible, los eventos del pipeline solo avisan; un comando explícito de memoria falla
con un mensaje claro.
