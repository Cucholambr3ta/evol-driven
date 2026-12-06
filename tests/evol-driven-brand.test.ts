import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { helpText } from "../lib/gentle-shell-launcher.ts";

const root = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("E1: manifest identity is evol-driven 0.1.0, private, with a single evol-driven bin", () => {
	const pkg = JSON.parse(read("package.json"));
	assert.equal(pkg.name, "evol-driven");
	assert.equal(pkg.version, "0.1.0");
	assert.equal(pkg.private, true);
	assert.deepEqual(Object.keys(pkg.bin), ["evol-driven"]);
	assert.doesNotMatch(JSON.stringify(pkg.keywords), /gentle/i);
	assert.doesNotMatch(pkg.repository.url, /Gentleman-Programming/);
});

test("E1: the launcher help presents the product as evol-driven, never as gentle-shell", () => {
	const help = helpText();
	assert.match(help, /^Usage: evol-driven /);
	assert.doesNotMatch(help, /^\s*gentle-shell /m, "no help line starts with the old command name");
	assert.doesNotMatch(help, /Usage: gentle-shell/);
});

test("E1: bilingual README, own trademark notice and third-party notices ship with the package", () => {
	for (const file of ["README.md", "README.en.md", "TRADEMARKS.md", "THIRD_PARTY_NOTICES.md", "LICENSE", "LICENSES/Apache-2.0.txt", "assets/brand/EVOL_LOGOTIPO_MASTER.svg"]) {
		assert.ok(existsSync(join(root, file)), `${file} exists`);
	}
	const files: string[] = JSON.parse(read("package.json")).files;
	for (const file of ["README.md", "README.en.md", "TRADEMARKS.md", "THIRD_PARTY_NOTICES.md"]) assert.ok(files.includes(file), `${file} is packed`);
	assert.match(read("README.md"), /\]\(docs\/readme-reference\.md/);
	assert.match(read("README.md"), /basado en \*\*gentle-shell\*\*/i);
	assert.match(read("README.en.md"), /Based on \*\*gentle-shell\*\*/);
	assert.match(read("LICENSE"), /Mario Zechner/, "the inherited MIT copyright notice is kept");
});

test("E1: the Gentle logo is not shipped as brand asset", () => {
	assert.equal(existsSync(join(root, "assets/gentle-logo-only.png")), false);
	assert.doesNotMatch(read("package.json"), /gentle-logo/);
});
