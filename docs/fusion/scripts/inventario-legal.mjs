// Inventario legal reproducible (E1): licencias declaradas de dependencias, skills y activos.
// Uso: node docs/fusion/scripts/inventario-legal.mjs > docs/fusion/legal/inventario-legal.json
// Solo lee; no inventa: lo que no declara licencia queda como "NO DECLARADA".
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../../", import.meta.url).pathname;
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const out = { generado: "determinista", paquete: { name: pkg.name, version: pkg.version, license: pkg.license }, dependencias: [], peer: [], skills: [], skillsEvol: [], activos: [], binariosExternos: [] };

function licenseOf(p) {
	const l = p.license ?? (Array.isArray(p.licenses) ? p.licenses.map((x) => x.type).join(" OR ") : undefined);
	return typeof l === "object" && l ? l.type : l ?? "NO DECLARADA";
}
const seen = new Set();
function walk(name, from) {
	const dir = join(from, "node_modules", name);
	const manifest = existsSync(join(dir, "package.json")) ? join(dir, "package.json") : join(root, "node_modules", name, "package.json");
	if (!existsSync(manifest) || seen.has(manifest)) return;
	seen.add(manifest);
	const p = JSON.parse(readFileSync(manifest, "utf8"));
	out.dependencias.push({ name: p.name, version: p.version, license: licenseOf(p), repository: typeof p.repository === "string" ? p.repository : p.repository?.url });
	for (const dep of Object.keys(p.dependencies ?? {})) walk(dep, root);
}
for (const dep of Object.keys(pkg.dependencies ?? {})) walk(dep, root);
for (const [name] of Object.entries(pkg.peerDependencies ?? {})) {
	const m = join(root, "node_modules", name, "package.json");
	const p = existsSync(m) ? JSON.parse(readFileSync(m, "utf8")) : null;
	out.peer.push({ name, version: p?.version ?? "no instalada", license: p ? licenseOf(p) : "NO VERIFICADA" });
}
for (const d of readdirSync(join(root, "skills"))) {
	const f = join(root, "skills", d, "SKILL.md");
	if (!existsSync(f)) continue;
	const m = readFileSync(f, "utf8").match(/^license:\s*(.+)$/m);
	out.skills.push({ skill: d, license: m ? m[1].trim() : "NO DECLARADA" });
}
// catálogo propio de evol (E9): licencia por unidad (frontmatter es/) y la declarada en el manifiesto
if (existsSync(join(root, "skills-evol", "manifest.json"))) {
	const manifest = JSON.parse(readFileSync(join(root, "skills-evol", "manifest.json"), "utf8")).skills;
	for (const d of readdirSync(join(root, "skills-evol"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
		const f = join(root, "skills-evol", d, "es", "SKILL.md");
		const m = existsSync(f) ? readFileSync(f, "utf8").match(/^license:\s*(.+)$/m) : null;
		out.skillsEvol.push({ skill: d, license: m ? m[1].trim() : "NO DECLARADA", manifiesto: manifest[d]?.licencia ?? "NO DECLARADA", atribucion: existsSync(join(root, "skills-evol", d, "references", "ATRIBUCION.md")) });
	}
}
for (const f of ["assets/brand/EVOL_LOGOTIPO_MASTER.svg", "assets/brand/EVOL-O.svg", "assets/sounds/attention.wav", "assets/sounds/error.wav", "assets/sounds/success.wav"]) {
	if (existsSync(join(root, f))) out.activos.push({ ruta: f, bytes: statSync(join(root, f)).size });
}
out.dependencias.sort((a, b) => a.name.localeCompare(b.name));
out.skills.sort((a, b) => a.skill.localeCompare(b.skill));
console.log(JSON.stringify(out, null, 2));
