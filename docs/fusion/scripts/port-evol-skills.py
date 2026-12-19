#!/usr/bin/env python3
"""E9/T3: porta el catálogo de skills de evol-driven-system (solo lectura) a skills-evol/ del producto.
Cambios mecánicos y registrados: unidad con variante es/, evals en la raíz de la unidad, licencia MIT (D19),
renombres de siglas (D15: odd-api→oapidd, odd-obs→obsdd) y manifest.json (alcance paquete, sin aprobaciones).
Uso: port-evol-skills.py <origen/skills> <destino/skills-evol>"""
import json, re, shutil, sys
from pathlib import Path

src, dst = Path(sys.argv[1]), Path(sys.argv[2])
RENAME = {"odd-api": "oapidd", "odd-obs": "obsdd"}
TEXT = [("ODD_API", "OAPIDD"), ("ODD_OBS", "OBSDD"), ("odd-api", "oapidd"), ("odd-obs", "obsdd")]
VERSION = "0.1.0"

def fix(text: str) -> str:
    for a, b in TEXT:
        text = text.replace(a, b)
    return text

origin = json.loads((src / "manifest.json").read_text())["skills"]
manifest = {"version": 1, "skills": {}}
if dst.exists():
    for child in dst.iterdir():
        shutil.rmtree(child) if child.is_dir() else child.unlink()
dst.mkdir(parents=True, exist_ok=True)
for folder in sorted(p for p in src.iterdir() if p.is_dir()):
    old = folder.name
    new = RENAME.get(old, old)
    unit = dst / new
    (unit / "es").mkdir(parents=True)
    md = fix((folder / "SKILL.md").read_text(encoding="utf-8"))
    md = re.sub(r"^name: .*$", f"name: {new}", md, count=1, flags=re.M)
    md = re.sub(r"^license: .*$", "license: MIT", md, count=1, flags=re.M)
    (unit / "es" / "SKILL.md").write_text(md, encoding="utf-8")
    evals = folder / "evals"
    if evals.is_dir():
        (unit / "evals").mkdir()
        for f in sorted(evals.iterdir()):
            (unit / "evals" / f.name).write_text(fix(f.read_text(encoding="utf-8")).replace(f"skills/{old}/", f"skills-evol/{new}/").replace(f"skills/{new}/", f"skills-evol/{new}/").replace("file://../SKILL.md", "file://../es/SKILL.md"), encoding="utf-8")
    m = origin[old]
    entry = {"alcance": "paquete", "fases": m["fases"], "origen": "evol-driven-system v0.5.0", "licencia": "MIT", "version": VERSION}
    if m.get("disciplina"):
        entry["disciplina"] = fix(m["disciplina"])
    manifest["skills"][new] = entry
(dst / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(len(manifest["skills"]), "skills")
