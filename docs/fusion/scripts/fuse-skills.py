#!/usr/bin/env python3
"""E9/T4: fusiones mínimas de §11.5 sobre skills-evol/ (ejecutar DESPUÉS de port-evol-skills.py; idempotente).
Cada fusión: la unidad de evol prevalece; lo absorbido entra como references/ literal con su aviso de licencia
(Apache-2.0) y una sección nueva en es/SKILL.md; la procedencia queda en manifest.json y en skills-fusiones.json."""
import json, re, shutil
from pathlib import Path

root = Path(__file__).resolve().parents[3]
cat, shell = root / "skills-evol", root / "skills"
MARK = "<!-- fusion:"

FUSIONES = [
 dict(id="incorporar-skill", absorbe=[("skill-creator", "skills/skill-creator", "creator")],
  seccion="""## Crear o actualizar una skill propia

Esta skill también cubre crear una skill nueva o cambiar una existente (fusión con `skill-creator` del shell; el texto original está en `references/skill-creator.md`). Reglas que se conservan:

- Crea una skill solo si el flujo se repite entre sesiones, si el comportamiento genérico necesita restricciones del proyecto o si un árbol de decisión ayuda a elegir con seguridad. No para una tarea puntual, documentación genérica o reglas que ya viven en el código o en las pruebas. Si una skill existente lo cubre, actualízala en lugar de crear otra.
- Una skill es un contrato de ejecución para el modelo, no documentación para personas: `SKILL.md` conciso (objetivo 180–450 tokens, máximo 1000), instrucciones en imperativo con puertas concretas y la `description` en una sola línea con las palabras de activación primero. Plantillas y esquemas van en `assets/`; explicaciones largas, en `references/`.
- Nombre en kebab-case; en el producto la unidad es `skills-evol/<id>/` con una carpeta por idioma (`es/`, `en/`), cada una con su `SKILL.md`, y las pruebas de activación en `evals/` (ver `evaluar-skill`).
- Termina diciendo qué archivos creaste o cambiaste, si es nueva o una actualización, qué `assets/` o `references/` añadiste y que la skill **sigue sin auditar ni aprobar**: crearla no la aprueba.
"""),
 dict(id="evaluar-skill", absorbe=[("skill-improver", "skills/skill-improver", "improver")],
  seccion="""## Mejorar una skill existente

Esta skill también audita y mejora el estilo de skills ya escritas (fusión con `skill-improver` del shell; texto original en `references/skill-improver.md`). Reglas que se conservan:

- Por defecto solo auditas: modificas archivos únicamente si la persona pide aplicar las mejoras.
- `SKILL.md` es la fuente de verdad: conserva la intención del autor, las reglas críticas, la semántica de activación y lo que debe devolver. No borres contenido valioso en silencio: si algo es largo, muévelo a `references/` o `assets/`.
- No inventes activadores, políticas ni reglas de dominio. Si dos reglas chocan o la intención no está clara, repórtalo para revisión humana y no lo reescribas.
- Revisa: metadatos (`name`, `description` en una línea, licencia), claridad de los activadores, orden de secciones, tamaño, que sea accionable, puertas de decisión como tabla compacta, contrato de salida y referencias locales.
- Devuelve un informe por skill con severidad y el cambio exacto propuesto; si se aplicó, qué archivos cambiaron y qué ambigüedades quedan.
- Mejorar una skill cambia su huella: la aprobación anterior deja de valer y hay que auditarla y aprobarla de nuevo.
"""),
 dict(id="diseno-frontend", absorbe=[("gentle-ui-design", "skills/gentle-ui-design", "ui-design")],
  seccion="""## Referencias de diseño de interfaz

Esta skill incorpora la guía de `gentle-ui-design` del shell (fusión; archivos originales en `references/ui-design/`). Elige la referencia según el problema:

| Problema | Referencia |
| --- | --- |
| Propósito difuso, texto débil o dirección genérica | `references/ui-design/task-and-content.md` |
| Búsqueda, colecciones grandes o comparación difícil | `references/ui-design/browse-and-compare.md` |
| Jerarquía plana, desorden o poca respuesta visible | `references/ui-design/composition-and-feedback.md` |
| Pantallas estrechas, acceso por teclado o táctil, estados que faltan | `references/ui-design/adaptive-interfaces.md` |
| Animación, transiciones, 3D, WebGL o escenas con desplazamiento | `references/ui-design/motion-and-spatial.md` |

Para la experiencia de las personas usuarias (quién la usa y si de verdad se puede usar) combina esta skill con `uxdd` y `udd`.
"""),
 dict(id="verificador", absorbe=[],
  referencia="judgment-day",
  seccion="""## Revisión adversarial doble (opcional)

Para un cambio de alto riesgo la persona puede pedir la revisión ciega doble de la skill `judgment-day` (conserva su propia skill y sus agentes `jd-*`; es la revisión opcional que el producto mantiene). El verificador no la lanza por su cuenta: la propone, y la persona decide. Esa revisión no sustituye tu comprobación en solo lectura ni la aprobación humana de cada fase.
"""),
]

trace = []
for f in FUSIONES:
    unit = cat / f["id"]
    es = unit / "es" / "SKILL.md"
    text = es.read_text(encoding="utf-8")
    if MARK not in text:
        text = text.rstrip("\n") + f"\n\n{MARK} {f['id']} -->\n" + f["seccion"]
        es.write_text(text, encoding="utf-8")
    if f["absorbe"]:
        text = es.read_text(encoding="utf-8")
        es.write_text(re.sub(r"^license: .*$", "license: MIT AND Apache-2.0", text, count=1, flags=re.M), encoding="utf-8")
    absorbed = []
    for name, rel, kind in f["absorbe"]:
        src = root / rel
        refs = unit / "references"
        refs.mkdir(exist_ok=True)
        if kind == "ui-design":
            (refs / "ui-design").mkdir(exist_ok=True)
            for r in sorted((src / "references").iterdir()):
                shutil.copyfile(r, refs / "ui-design" / r.name)
            shutil.copyfile(src / "SKILL.md", refs / "ui-design" / "gentle-ui-design.md")
        else:
            shutil.copyfile(src / "SKILL.md", refs / f"{name}.md")
        absorbed.append(dict(origen=name, ruta=rel, licencia="Apache-2.0", autor="gentleman-programming"))
    if absorbed:
        (unit / "references" / "ATRIBUCION.md").write_text(
            "# Atribución\n\nLos archivos de esta carpeta proceden de skills de gentle-shell, fusionadas aquí (E9/T4):\n\n"
            + "".join(f"- `{a['origen']}` (`{a['ruta']}`): licencia {a['licencia']}, autor {a['autor']}. Texto original sin cambios.\n" for a in absorbed)
            + "\nLicencia Apache-2.0: https://www.apache.org/licenses/LICENSE-2.0 . El resto de la unidad es MIT.\n", encoding="utf-8")
    trace.append(dict(unidad=f["id"], absorbe=absorbed, enlaza=f.get("referencia"), seccion_añadida=f["seccion"].splitlines()[0].lstrip("# ")))

man = json.loads((cat / "manifest.json").read_text())
for f in FUSIONES:
    if f["absorbe"]:
        e = man["skills"][f["id"]]
        e["origen"] = "evol-driven-system v0.5.0 + " + ", ".join(a[0] + " (gentle-shell, Apache-2.0)" for a in f["absorbe"])
        e["licencia"] = "MIT AND Apache-2.0"
(cat / "manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
(root / "docs/fusion/inventarios/skills-fusiones.json").write_text(json.dumps(dict(fecha="2026-12-19", fusiones=trace), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(len(trace), "fusiones")
