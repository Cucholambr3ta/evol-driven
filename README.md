<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/EVOL_LOGOTIPO_BLANCO.png">
    <img src="assets/brand/EVOL_LOGOTIPO_NEGRO.png" width="360" alt="Evol">
  </picture>
</div>

# evol-driven

[English](README.en.md) · **Español**

Agente de código para desarrollo controlado, construido sobre [Pi](https://github.com/earendil-works/pi). Integra el
pipeline de fases con aprobación humana firmada de *evol-driven-system* en un harness de agente con memoria en Engram.

> **Estado: 0.1.0, en integración, sin publicar.** El paquete es `private`: no se publica en npm hasta que la persona
> responsable lo autorice. Ver `docs/fusion/` para el plan, la línea base y los informes de cada etapa.

## Origen y licencia

- Basado en **gentle-shell** (paquete `gentle-pi`, MIT, © Mario Zechner y colaboradores), sin relación oficial ni
  patrocinio de sus autores. Los avisos de copyright y las licencias de terceros están en [LICENSE](LICENSE) y
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- La política de marcas heredada se conserva en [docs/heredado/TRADEMARKS-gentle-shell.md](docs/heredado/TRADEMARKS-gentle-shell.md);
  este producto usa nombre y marca propios (ver [TRADEMARKS.md](TRADEMARKS.md)).
- El README original del proyecto base se conserva en [docs/heredado/README-gentle-shell.md](docs/heredado/README-gentle-shell.md).

## Flujo de trabajo

Pipeline de seis fases (`briefing → spec → plan → build → qa → retro`) fusionado con ODD: exploración proporcional,
documento de trabajo, delegación con razón y evidencia observada, más una *revisión nativa* (native review) opcional. Cada fase avanza
solo con disciplinas verificadas **y** aprobación humana firmada; el agente nunca aprueba ni avanza.
Detalle en [docs/evol/flujo.md](docs/evol/flujo.md); el ODD heredado, en [docs/readme-reference.md](docs/readme-reference.md#organic-driven-development).

## Uso

```bash
pnpm install        # requiere Node ≥ 24
evol-driven --help
evol-driven evol --help   # comandos del pipeline
evol-driven init          # adopta la carpeta actual como proyecto evol
evol-driven doctor        # diagnóstico de solo lectura
```

- Comandos, comandos de sesión `/evol-*` y herramientas del agente: [docs/evol/referencia.md](docs/evol/referencia.md).
- Seguridad, privacidad, compatibilidad con evol 0.5 y recuperación: [docs/evol/seguridad.md](docs/evol/seguridad.md).
- Referencia técnica heredada del harness (en inglés): [docs/readme-reference.md](docs/readme-reference.md).
- Plan, decisiones e informes de cada etapa: `docs/fusion/`.
