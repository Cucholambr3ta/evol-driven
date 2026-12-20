import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { buildSbom, sbomMatches } from "../scripts/generate-sbom.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const pkg = JSON.parse(read("package.json"));

test("deps: the committed SBOM equals the one derived from package.json and pnpm-lock.yaml", () => {
	assert.ok(sbomMatches(JSON.parse(read("docs/fusion/evidencias/sbom.cdx.json")), buildSbom()));
});

test("deps: every component carries a SHA-512 integrity hash from the lockfile", () => {
	const sbom = buildSbom();
	assert.ok(sbom.components.length > 0);
	for (const c of sbom.components) assert.match(c.hashes?.[0]?.content ?? "", /^[0-9a-f]{128}$/, c.name);
});

test("deps: DEPENDENCIES.md names every declared dependency and the Node floor", () => {
	const text = read("DEPENDENCIES.md");
	for (const group of ["dependencies", "devDependencies", "peerDependencies"]) {
		for (const name of Object.keys(pkg[group] ?? {})) assert.ok(text.includes(name), `${name} (${group})`);
	}
	assert.ok(text.includes(pkg.engines.node));
});

test("deps: every shipped component has a line in THIRD_PARTY_NOTICES.md", () => {
	const notices = read("THIRD_PARTY_NOTICES.md");
	for (const c of buildSbom().components) {
		// Per-platform binary packages are covered by one wildcard paragraph that lists every platform and version.
		const platform = /^(@ff-labs\/fff-bin-|@yuuang\/ffi-rs-)(.+)$/.exec(c.name);
		const covered = platform ? notices.includes(`${platform[1]}*`) && notices.includes(platform[2]) && notices.includes(c.version) : notices.includes(c.name);
		assert.ok(covered, `${c.name}@${c.version} is not in THIRD_PARTY_NOTICES.md`);
	}
});

test("deps: removed dependencies stay removed", () => {
	const all = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
	for (const name of ["zod", "@modelcontextprotocol/sdk"]) assert.equal(all[name], undefined, name);
});

test("deps: the changelog tops with the package version", () => {
	assert.match(read("CHANGELOG.md"), new RegExp(`^## \\[${pkg.version.replaceAll(".", "\\.")}\\]`, "m"));
});

test("deps: the packaged files include the dependency inventory, the changelog and the SBOM", () => {
	for (const name of ["DEPENDENCIES.md", "CHANGELOG.md", "THIRD_PARTY_NOTICES.md"]) assert.ok(pkg.files.includes(name), name);
	assert.ok(pkg.files.includes("docs/") || pkg.files.some((f: string) => "docs/fusion/evidencias/sbom.cdx.json".startsWith(f)));
});

test("the SBOM check tolerates a license one platform cannot read, and nothing else", async () => {
	const { sbomMatches } = await import("../scripts/generate-sbom.mjs");
	const bom = (license: string | null, hash = "aa") => ({ bomFormat: "CycloneDX", components: [{ name: "x", hashes: [{ content: hash }], licenses: [{ license: license ? { id: license } : { name: "NOASSERTION" } }] }] });
	assert.equal(sbomMatches(bom("MIT"), bom("MIT")), true);
	assert.equal(sbomMatches(bom(null), bom("MIT")), true);
	assert.equal(sbomMatches(bom("MIT"), bom(null)), true);
	assert.equal(sbomMatches(bom("MIT"), bom("ISC")), false);
	assert.equal(sbomMatches(bom("MIT"), bom("MIT", "bb")), false);
});
