// Genera un gate-log con el CÓDIGO REAL de evol v0.5.0 (dist/core/gate.js) y una clave temporal.
// Uso: node generar-fixture.mjs <dist/core/gate.js> <dir-salida>
import { pathToFileURL } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
const [gateJs, out] = process.argv.slice(2);
const g = await import(pathToFileURL(gateJs).href);
mkdirSync(out, { recursive: true });
const key = randomBytes(32);
writeFileSync(join(out, "clave.hex"), key.toString("hex"));
const h = (c) => ({ "docs/briefing.md": c.repeat(64).slice(0, 64) });
g.appendApproval(out, key, { phase: "briefing", approver: "persona", artifacts: h("a") });
g.appendApproval(out, key, { phase: "spec", approver: "persona", artifacts: h("b"), anulacion: "sin interrogar: motivo de prueba ñ" });
g.appendCycleOpen(out, key, { approver: "persona", ciclo: 2, phase: "briefing" });
g.appendApproval(out, key, { phase: "briefing", approver: "persona", artifacts: h("c"), ciclo: 2 });
console.log(g.logPath(out));
