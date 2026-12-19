#!/usr/bin/env python3
"""E9/T7: pone en la lista del enrutador de cada evals/promptfooconfig.yaml la descripción vigente de las 64 skills.
Los casos (casos.yaml) NO se tocan. Conserva el orden existente y añade las que faltaban al final (idempotente)."""
import re
from pathlib import Path

cat = Path(__file__).resolve().parents[3] / "skills-evol"
desc = {}
for f in sorted(cat.glob("*/es/SKILL.md")):
    m = re.search(r"^description: >-\n((?:  .*\n)+)", f.read_text(encoding="utf-8"), re.M)
    desc[f.parent.parent.name] = " ".join(x.strip() for x in m.group(1).splitlines())
line = re.compile(r"^      - ([a-z0-9-]+): .*$")
changed = 0
for cfg in sorted(cat.glob("*/evals/promptfooconfig.yaml")):
    lines = cfg.read_text(encoding="utf-8").split("\n")
    idx = [i for i, l in enumerate(lines) if line.match(l)]
    start, end = idx[0], idx[-1]
    order = [line.match(lines[i]).group(1) for i in idx] + [k for k in desc if k not in {line.match(lines[i]).group(1) for i in idx}]
    block = [f"      - {k}: {desc[k]}" for k in order if k in desc]
    new = lines[:start] + block + lines[end + 1:]
    if new != lines:
        cfg.write_text("\n".join(new), encoding="utf-8"); changed += 1
print(changed, "configuraciones actualizadas")
