import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { __testing } from "../extensions/gentle-ai.ts";

// D50: per-language byte caps for the orchestrator core. `en` is the live core; `es` is bound to the
// measurement translation (D46) until the Spanish core ships. Tokens: not measured (no tokenizer yet).
const CAPS = { en: { core: 9350 }, es: { core: 11050 } } as const;
const root = join(import.meta.dirname, "..");

test("D50: the English orchestrator core fits its per-language cap", () => {
	const core = __testing.renderOrchestratorPrompt(join(root, "assets")).replaceAll(join(root, "assets"), "/fixture/assets");
	assert.ok(Buffer.byteLength(core, "utf8") <= CAPS.en.core, `en core ${Buffer.byteLength(core, "utf8")} B`);
});

test("D50: the Spanish core measurement fits the Spanish cap, and the caps are distinct", () => {
	const es = readFileSync(join(root, "docs", "fusion", "medidas", "nucleo-orquestador.es-solo-medicion.md"));
	assert.ok(es.length <= CAPS.es.core, `es core ${es.length} B`);
	assert.ok(CAPS.es.core > CAPS.en.core, "Spanish needs a larger cap than English (D50)");
});
