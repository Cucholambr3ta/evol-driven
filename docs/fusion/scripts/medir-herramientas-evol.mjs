// Costo en prompt de las declaraciones de las herramientas de evol (E7, T8 / R14). No forma parte del paquete (D8).
// Uso: node --experimental-strip-types docs/fusion/scripts/medir-herramientas-evol.mjs [--tokens]
// Bytes: local. Tokens (opcional, --tokens): proxy NVIDIA como medir-tokens.mjs; envía SOLO las declaraciones del producto.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..", "..", "..");
const ext = (await import(pathToFileURL(join(root, "extensions", "evol.ts")).href)).default;
const declaraciones = (locale) => {
	const tools = [];
	ext({ registerTool: (t) => tools.push({ name: t.name, description: t.description, parameters: t.parameters }), registerCommand() {}, on() {}, getActiveTools: () => [], setActiveTools() {} }, { LC_ALL: locale });
	return tools;
};
const bytes = (s) => Buffer.byteLength(s, "utf8");
const filas = {};
for (const [idioma, locale] of [["en", "en_US.UTF-8"], ["es", "es_ES.UTF-8"]]) {
	const tools = declaraciones(locale);
	const texto = JSON.stringify(tools);
	filas[idioma] = { herramientas: tools.length, bytes: bytes(texto), texto };
}
if (process.argv.includes("--tokens")) {
	let key = process.env.NVIDIA_API_KEY;
	if (!key) key = readFileSync(join(homedir(), ".config", "evol-nvidia.env"), "utf8").match(/^NVIDIA_API_KEY=(.+)$/m)?.[1]?.trim();
	if (!key) { console.error("Falta NVIDIA_API_KEY; no se midieron tokens."); process.exit(2); }
	const pt = async (text) => (await (await fetch("https://integrate.api.nvidia.com/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: "nvidia/nemotron-3.5-lightning-30b-a3b", max_tokens: 1, messages: [{ role: "user", content: text }] }) })).json()).usage.prompt_tokens;
	const base = await pt("x");
	for (const f of Object.values(filas)) f.tokens = (await pt(f.texto)) - base;
}
for (const [idioma, f] of Object.entries(filas)) console.log(JSON.stringify({ idioma, herramientas: f.herramientas, bytes: f.bytes, ...(f.tokens !== undefined ? { tokensProxyNvidia: f.tokens } : {}) }));
