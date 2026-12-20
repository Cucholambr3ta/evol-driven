import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { EVOL_TOOLS } from "../lib/evol/agent-tools.ts";
import { SESSION_COMMANDS } from "../lib/evol/session-commands.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const PAIRS: Array<[string, string]> = [
	["README.md", "README.en.md"],
	["docs/evol/flujo.md", "docs/evol/flujo.en.md"],
	["docs/evol/referencia.md", "docs/evol/referencia.en.md"],
	["docs/evol/seguridad.md", "docs/evol/seguridad.en.md"],
];

const headings = (text: string) => [...text.matchAll(/^(#{1,3}) /gm)].map((m) => m[1]);
const localLinks = (text: string) =>
	[...text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].map((m) => m[1]).filter((href) => !/^[a-z]+:/i.test(href));

test("docs: each Spanish page has an English twin with the same heading structure and table rows", () => {
	for (const [es, en] of PAIRS) {
		assert.ok(existsSync(join(ROOT, es)) && existsSync(join(ROOT, en)), `${es} and ${en} exist`);
		assert.deepEqual(headings(read(en)), headings(read(es)), `${en} mirrors the headings of ${es}`);
		const rows = (text: string) => text.split("\n").filter((line) => line.startsWith("|")).length;
		assert.equal(rows(read(en)), rows(read(es)), `${en} mirrors the table rows of ${es}`);
	}
});

test("docs: relative links of the product pages resolve", () => {
	for (const [es, en] of PAIRS) {
		for (const file of [es, en]) {
			for (const href of localLinks(read(file))) {
				assert.ok(existsSync(resolve(ROOT, dirname(file), href)), `${file} links to missing ${href}`);
			}
		}
	}
});

test("docs: the reference names every agent tool and every session command, in both languages", () => {
	for (const file of ["docs/evol/referencia.md", "docs/evol/referencia.en.md"]) {
		const text = read(file);
		for (const name of Object.keys(EVOL_TOOLS)) assert.ok(text.includes(`\`${name}\``), `${file} documents ${name}`);
		for (const name of SESSION_COMMANDS) assert.ok(text.includes(`/${name}`), `${file} documents /${name}`);
		assert.ok(text.includes("/evol-tower"), `${file} documents /evol-tower`);
	}
});

test("docs: the reference never presents an approving agent tool", () => {
	for (const name of Object.keys(EVOL_TOOLS)) assert.doesNotMatch(name, /approve|next|advance/, name);
});
