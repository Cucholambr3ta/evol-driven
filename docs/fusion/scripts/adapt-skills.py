#!/usr/bin/env python3
"""E9/T5 (paso 1): adapta el texto es del catálogo al producto (idempotente, ejecutar tras port + fuse).
- comandos `evol <cmd>` → `evol-driven evol <cmd>` (el ejecutable es evol-driven, D12);
- sin servidor MCP `evol` (D7): las consultas son herramientas Pi `evol_*`;
- sin instalación por IDE (D1): `install` enlaza en el proyecto o, con --global, en el home de Pi."""
import re
from pathlib import Path

cat = Path(__file__).resolve().parents[3] / "skills-evol"
CMDS = "disciplines sprint skills docs verify init coverage status security risk interrogate impact doctor trace report memory mejora lessons knowledge index handoff export diagrams checkpoint".split()
pat = re.compile(r"(?<![\w./-])(?<!evol-driven )evol (" + "|".join(CMDS) + r")\b")
SPECIFIC = [
 ("la herramienta del MCP `evol`", "la herramienta Pi `evol_*` correspondiente"),
 ("pregúntale en qué IDE la quiere y, con su «sí» en el chat, ejecuta `evol-driven evol skills install <nombre> --agente <id>` (o `--global` si lo pide)",
  "pregúntale si la quiere solo en este proyecto o en todos los proyectos y, con su «sí» en el chat, ejecuta `evol-driven evol skills install <nombre>` (o con `--global` si lo pide)"),
 ("dile que escriba en el IDE `! ", "dile que escriba en la sesión `! "),
]
changed = 0
for f in sorted(cat.glob("*/es/SKILL.md")):
    text = f.read_text(encoding="utf-8")
    new = re.sub(r"`[^`\n]*`", lambda m: pat.sub(r"evol-driven evol \1", m.group(0)), text)
    for a, b in SPECIFIC:
        new = new.replace(a, b)
    if new != text:
        f.write_text(new, encoding="utf-8"); changed += 1
print(changed, "archivos adaptados")
