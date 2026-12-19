// Medición opcional de tokens del núcleo del orquestador por idioma (R14 / D50). No forma parte del paquete (D8).
// Uso: node --experimental-strip-types docs/fusion/scripts/medir-tokens.mjs [--modelo <id>]
// Lee NVIDIA_API_KEY del entorno o de ~/.config/evol-nvidia.env (nunca la imprime). Envía a NVIDIA SOLO texto del producto
// (assets del orquestador y declaraciones de herramientas). El tokenizador es el del modelo NVIDIA elegido: es un PROXY, no Claude.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..", "..", "..");
const modelo = process.argv.includes("--modelo") ? process.argv[process.argv.indexOf("--modelo") + 1] : "nvidia/nemotron-3.5-lightning-30b-a3b";
const URL = "https://integrate.api.nvidia.com/v1/chat/completions";

function clave() {
	if (process.env.NVIDIA_API_KEY) return process.env.NVIDIA_API_KEY;
	try {
		const m = readFileSync(join(homedir(), ".config", "evol-nvidia.env"), "utf8").match(/^NVIDIA_API_KEY=(.+)$/m);
		if (m) return m[1].trim();
	} catch {}
	console.error("Falta NVIDIA_API_KEY (entorno o ~/.config/evol-nvidia.env). No se midió nada.");
	process.exit(2);
}
const key = clave();

async function promptTokens(text) {
	const res = await fetch(URL, {
		method: "POST",
		headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
		body: JSON.stringify({ model: modelo, max_tokens: 1, messages: [{ role: "user", content: text }] }),
	});
	if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
	return (await res.json()).usage.prompt_tokens;
}

const ext = await import(pathToFileURL(join(root, "extensions", "gentle-ai.ts")).href);
const agents = (await import(pathToFileURL(join(root, "extensions", "gentle-agents.ts")).href)).default;
const policy = await import(pathToFileURL(join(root, "lib", "background-subagents-policy.ts")).href);
const assets = join(root, "assets");
const render = (locale) => ext.__testing.renderOrchestratorPrompt(assets, undefined, undefined, "organic", false, locale).replaceAll(assets, "/fixture/assets");

const tmp = mkdtempSync(join(tmpdir(), "medir-tokens-"));
let declaraciones;
try {
	mkdirSync(join(tmp, ".pi", "gentle-ai"), { recursive: true });
	writeFileSync(join(tmp, ".pi", "gentle-ai", policy.BACKGROUND_SUBAGENTS_FILE), JSON.stringify({ schema: policy.BACKGROUND_SUBAGENTS_SCHEMA, policy: "off" }));
	const tools = new Map();
	const pi = { on() {}, registerCommand() {}, registerShortcut() {}, registerMessageRenderer() {}, registerEntryRenderer() {}, events: { on() {}, emit() {} }, registerTool(t) { tools.set(t.name, t); } };
	agents(pi, { GENTLE_PI_CONFIG_HOME: tmp }, { home: tmp, agentHome: tmp });
	declaraciones = JSON.stringify(["orchestrator_session_id", "orchestrator_list", "subagent_run"].map((n) => ({ name: tools.get(n).name, description: tools.get(n).description, parameters: tools.get(n).parameters })));
} finally {
	rmSync(tmp, { recursive: true, force: true });
}

const bytes = (s) => Buffer.byteLength(s, "utf8");
const textos = { "núcleo en": render("en"), "núcleo es": render("es"), declaraciones: declaraciones };
const base = await promptTokens("x");
const filas = {};
for (const [nombre, texto] of Object.entries(textos)) {
	const lecturas = [];
	for (let i = 0; i < 3; i++) lecturas.push((await promptTokens(texto)) - base);
	lecturas.sort((a, b) => a - b);
	filas[nombre] = { bytes: bytes(texto), tokens: lecturas[1], lecturas };
}
const t = (n) => filas[n].tokens;
const out = {
	modelo, fecha: new Date().toISOString().slice(0, 10), nota: "PROXY NVIDIA, no tokenizador de Claude", sobrecoste_plantilla_restado: base - 1,
	filas, total_en: t("núcleo en") + t("declaraciones"), total_es: t("núcleo es") + t("declaraciones"),
	razon_nucleo_es_en: +(t("núcleo es") / t("núcleo en")).toFixed(3), razon_bytes_es_en: +(filas["núcleo es"].bytes / filas["núcleo en"].bytes).toFixed(3),
};
console.log(JSON.stringify(out, null, 2));
