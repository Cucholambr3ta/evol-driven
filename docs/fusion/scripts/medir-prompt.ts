// E0.5: renderiza el núcleo del orquestador y mide bytes. Solo lectura.
// Uso: node --experimental-strip-types docs/fusion/scripts/medir-prompt.ts [salida.md]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { __testing } from "../../../extensions/gentle-ai.ts";

const assets = join(import.meta.dirname, "..", "..", "..", "assets");
const core = __testing.renderOrchestratorPrompt(assets).replaceAll(assets, "/fixture/assets");
const out = process.argv[2];
if (out) writeFileSync(out, core);
console.log(JSON.stringify({
	bytes: Buffer.byteLength(core, "utf8"),
	caracteres: [...core].length,
	lineas: core.split("\n").length,
	palabras: core.split(/\s+/).filter(Boolean).length,
}));
