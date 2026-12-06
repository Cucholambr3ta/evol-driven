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

El harness heredado trabaja con **ODD (Organic Driven Development)**: exploración proporcional, documento de
feature, delegación con razón y evidencia observada, más una *revisión nativa* (native review) elegida por la persona. Detalle en
[docs/readme-reference.md](docs/readme-reference.md#organic-driven-development). La fusión con el pipeline de fases
y su gate humano (D3) se incorpora en etapas posteriores.

## Uso

```bash
pnpm install        # requiere Node ^22.19.0 || >=23.6.0 (a ≥ 24 en una etapa posterior)
evol-driven --help
```

Referencia técnica heredada del harness: [docs/readme-reference.md](docs/readme-reference.md).
Los comandos humanos (`approve`, `next`) llegarán en etapas posteriores del plan.
