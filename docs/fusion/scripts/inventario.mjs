#!/usr/bin/env node
// Inventario reproducible de E0. Solo lectura sobre ambos repositorios.
// Uso: node docs/fusion/scripts/inventario.mjs <origen> <destino> <salida>
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { createHash } from "node:crypto";

const [origen, destino, salida] = process.argv.slice(2);
if (!origen || !destino || !salida) {
	console.error("uso: inventario.mjs <origen> <destino> <salida>");
	process.exit(2);
}
mkdirSync(salida, { recursive: true });

const IGNORE = new Set(["node_modules", ".git", "dist", ".evol"]);
function walk(dir, filter = () => true, out = []) {
	for (const name of readdirSync(dir).sort()) {
		if (IGNORE.has(name)) continue;
		const p = join(dir, name);
		const st = statSync(p);
		if (st.isDirectory()) walk(p, filter, out);
		else if (filter(p)) out.push(p);
	}
	return out;
}
const lines = (p) => readFileSync(p, "utf8").split("\n").length;
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const rel = (root, p) => relative(root, p);
const write = (name, data) => writeFileSync(join(salida, name), JSON.stringify(data, null, 2) + "\n");
const isTs = (p) => [".ts", ".mjs"].includes(extname(p));

// Módulos
function modulos(root, dirs) {
	const out = {};
	for (const d of dirs) {
		const base = join(root, d);
		if (!existsSync(base)) continue;
		out[d] = walk(base, isTs).map((p) => ({ ruta: rel(root, p), lineas: lines(p) }));
	}
	return out;
}
const modO = modulos(origen, ["src"]);
const modD = modulos(destino, ["extensions", "lib", "runtime", "scripts", "bin"]);
write("modulos-origen.json", modO);
write("modulos-destino.json", modD);

// Pruebas (llamadas it/test; no son ejecuciones)
function pruebas(root, dir, re) {
	const base = join(root, dir);
	const files = walk(base, (p) => /\.(test|devtest|maintest)\.(ts|mjs)$|runtime-harness\.mjs$/.test(p));
	return files.map((p) => ({
		ruta: rel(root, p),
		llamadas: (readFileSync(p, "utf8").match(re) || []).length,
		lineas: lines(p),
	}));
}
write("pruebas-origen.json", pruebas(origen, "tests", /^\s*(?:it|test)(?:\.each\([^)]*\))?\(/gm));
write("pruebas-destino.json", pruebas(destino, "tests", /^\s*(?:await\s+)?test\(/gm));

// Skills
function frontmatter(p) {
	const t = readFileSync(p, "utf8");
	const m = t.match(/^---\n([\s\S]*?)\n---/);
	const fm = {};
	if (m) for (const l of m[1].split("\n")) {
		const k = l.match(/^([A-Za-z_-]+):\s*(.*)$/);
		if (k) fm[k[1]] = k[2].replace(/^"|"$/g, "");
	}
	return fm;
}
function skills(root) {
	const dir = join(root, "skills");
	return readdirSync(dir).sort().filter((n) => existsSync(join(dir, n, "SKILL.md"))).map((n) => {
		const p = join(dir, n, "SKILL.md");
		const fm = frontmatter(p);
		return {
			carpeta: n, nombre: fm.name ?? null, licencia: fm.license ?? null,
			bytes: statSync(p).size, evals: existsSync(join(dir, n, "evals")), sha256: sha(p),
		};
	});
}
write("skills-origen.json", skills(origen));
write("skills-destino.json", skills(destino));

// Disciplinas
const dd = join(origen, "disciplines");
const disc = readdirSync(dd).filter((f) => f.endsWith(".json")).sort().map((f) => {
	const j = JSON.parse(readFileSync(join(dd, f), "utf8"));
	return { archivo: f, id: j.id, nombre: j.nombre, tipo: j.tipo, rol: j.rol, skill: j.skill, fases: j.fases, artefactos: (j.artefactos ?? []).length };
});
write("disciplinas.json", disc);

// Variables GENTLE_* y usos de gentle-ai / marca
function grepCount(root, dirs, re) {
	const counts = new Map();
	for (const d of dirs) {
		const base = join(root, d);
		if (!existsSync(base)) continue;
		for (const p of walk(base, (f) => /\.(ts|mjs|md|json|yml|yaml|sh)$/.test(f))) {
			const m = readFileSync(p, "utf8").match(re);
			if (m) for (const x of m) counts.set(x, (counts.get(x) ?? 0) + 1);
		}
	}
	return Object.fromEntries([...counts].sort());
}
const code = ["extensions", "lib", "runtime", "scripts", "bin", "tests", "assets", "skills", "docs"];
write("variables-gentle.json", grepCount(destino, code, /\bGENTLE_[A-Z0-9_]+\b/g));

function usos(root, dirs, re) {
	const out = [];
	for (const d of dirs) {
		const base = join(root, d);
		if (!existsSync(base)) continue;
		for (const p of walk(base, (f) => /\.(ts|mjs|json|yml|yaml)$/.test(f))) {
			const n = (readFileSync(p, "utf8").match(re) || []).length;
			if (n) out.push({ ruta: rel(root, p), coincidencias: n });
		}
	}
	return out;
}
write("usos-gentle-ai.json", usos(destino, ["extensions", "lib", "runtime", "scripts", "bin", ".github"], /gentle-ai\b|GENTLE_AI|gentle_ai/g));

// Dependencias
const pk = (r) => JSON.parse(readFileSync(join(r, "package.json"), "utf8"));
const po = pk(origen), pd = pk(destino);
write("dependencias.json", {
	origen: { name: po.name, version: po.version, engines: po.engines, dependencies: po.dependencies, devDependencies: po.devDependencies },
	destino: { name: pd.name, version: pd.version, engines: pd.engines, packageManager: pd.packageManager, dependencies: pd.dependencies, devDependencies: pd.devDependencies, peerDependencies: pd.peerDependencies, bin: pd.bin, scripts: Object.keys(pd.scripts ?? {}) },
});

// Resumen
const sum = (a) => a.reduce((x, y) => x + y, 0);
const tOrig = pruebas(origen, "tests", /^\s*(?:it|test)(?:\.each\([^)]*\))?\(/gm);
const tDest = pruebas(destino, "tests", /^\s*(?:await\s+)?test\(/gm);
write("resumen.json", {
	generado: "ver git log; script determinista",
	origen: { archivos_ts: sum(Object.values(modO).map((a) => a.length)), lineas_ts: sum(Object.values(modO).flat().map((m) => m.lineas)), archivos_prueba: tOrig.length, llamadas_prueba: sum(tOrig.map((t) => t.llamadas)), skills: skills(origen).length, disciplinas: disc.length },
	destino: { archivos_ts: sum(Object.values(modD).map((a) => a.length)), lineas_ts: sum(Object.values(modD).flat().map((m) => m.lineas)), archivos_prueba: tDest.length, llamadas_prueba: sum(tDest.map((t) => t.llamadas)), skills: skills(destino).length },
});
console.log(readFileSync(join(salida, "resumen.json"), "utf8"));
