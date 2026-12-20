#!/usr/bin/env node
// Deterministic CycloneDX 1.5 SBOM of the runtime closure, derived only from package.json + pnpm-lock.yaml
// (no timestamps, no network). `--check` fails when the committed file differs. Licenses come from the lockfile's
// installed copies when present (node_modules), otherwise "NOASSERTION": nothing is invented.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "docs", "fusion", "evidencias", "sbom.cdx.json");
const strip = (v) => String(v).replace(/\(.*$/s, "");

export function buildSbom(root = ROOT) {
	const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
	const lock = parse(readFileSync(join(root, "pnpm-lock.yaml"), "utf8"));
	const importer = lock.importers["."];
	const seeds = new Map(); // id -> role
	for (const [name, dep] of Object.entries(importer.dependencies ?? {})) seeds.set(`${name}@${strip(dep.version)}`, "required");
	// Pi packages are peers of the package and dev dependencies of this checkout: recorded with the pinned version.
	for (const name of Object.keys(pkg.peerDependencies ?? {})) {
		const dep = importer.devDependencies?.[name] ?? importer.dependencies?.[name];
		if (dep && !seeds.has(`${name}@${strip(dep.version)}`)) seeds.set(`${name}@${strip(dep.version)}`, "peer");
	}
	const roles = new Map();
	const walk = (rawKey, role) => {
		const id = strip(rawKey);
		if (roles.has(id) && (roles.get(id) === "required" || roles.get(id) === role)) return;
		roles.set(id, role === "peer" && roles.get(id) === "required" ? "required" : role);
		// The host Pi supplies these (peer dependencies): recorded, but their own tree is Pi's, not shipped here.
		if (id.startsWith("@earendil-works/")) return;
		const snap = lock.snapshots[rawKey] ?? Object.entries(lock.snapshots).find(([k]) => strip(k) === id)?.[1];
		for (const group of ["dependencies", "optionalDependencies"]) {
			for (const [n, v] of Object.entries(snap?.[group] ?? {})) walk(`${n}@${v}`, role);
		}
	};
	for (const [id, role] of seeds) walk(id, role);
	const components = [...roles.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, role]) => {
		const at = id.lastIndexOf("@");
		const name = id.slice(0, at), version = id.slice(at + 1);
		const integrity = lock.packages[id]?.resolution?.integrity;
		let license = "NOASSERTION";
		const installed = join(root, "node_modules", name, "package.json");
		if (existsSync(installed)) {
			const manifest = JSON.parse(readFileSync(installed, "utf8"));
			if (manifest.version === version) license = typeof manifest.license === "string" ? manifest.license : manifest.license?.type ?? "NOASSERTION";
		}
		const [alg, b64] = integrity ? integrity.split("-") : [];
		return {
			type: "library", "bom-ref": `pkg:npm/${name}@${version}`, name, version,
			scope: role === "peer" ? "optional" : "required",
			purl: `pkg:npm/${name.replace("@", "%40")}@${version}`,
			...(integrity ? { hashes: [{ alg: alg === "sha512" ? "SHA-512" : alg.toUpperCase(), content: Buffer.from(b64, "base64").toString("hex") }] } : {}),
			licenses: [{ license: license === "NOASSERTION" ? { name: "NOASSERTION" } : { id: license } }],
		};
	});
	return {
		bomFormat: "CycloneDX", specVersion: "1.5", version: 1,
		metadata: { component: { type: "application", name: pkg.name, version: pkg.version, licenses: [{ license: { id: pkg.license } }] } },
		components,
	};
}

// Licenses are read from installed copies, and platform binaries (optional dependencies) are installed
// only on their own OS. The check therefore ignores a license that one side could not read
// (NOASSERTION); every other field, and any two licenses that are both known, must be identical.
export function sbomMatches(committed, current) {
	const strip = (bom) => ({ ...bom, components: bom.components.map(({ licenses, ...rest }) => rest) });
	if (JSON.stringify(strip(committed)) !== JSON.stringify(strip(current))) return false;
	const known = (c) => c.licenses?.[0]?.license?.id;
	return committed.components.every((c, i) => !known(c) || !known(current.components[i]) || known(c) === known(current.components[i]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const text = `${JSON.stringify(buildSbom(), null, 2)}\n`;
	if (process.argv.includes("--check")) {
		if (!existsSync(OUT) || !sbomMatches(JSON.parse(readFileSync(OUT, "utf8")), JSON.parse(text))) { console.error("SBOM is out of date: run node scripts/generate-sbom.mjs"); process.exit(1); }
		console.log("SBOM matches package.json and pnpm-lock.yaml");
	} else { writeFileSync(OUT, text); console.log(`SBOM written (${JSON.parse(text).components.length} components)`); }
}
