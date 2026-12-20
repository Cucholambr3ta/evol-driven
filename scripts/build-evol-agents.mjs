#!/usr/bin/env node
// Generates the 35 discipline agents of evol (E8, R9) into assets/evol-agents/<locale>/evol-<id>.md, one set per
// language (D5). Deterministic: the same disciplines and catalogs always give the same bytes.
//   node scripts/build-evol-agents.mjs --write   regenerate
//   node scripts/build-evol-agents.mjs --check   fail if a file is missing, extra or different (used by CI and prepack)
// These are the DEFAULT agents (no project configuration). A project's `agentes.<ID>` section is applied when the
// agents are installed for that project, not here.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { generateAgents } from "../lib/evol/agents/generate.ts";
import { loadDisciplines } from "../lib/evol/disciplines.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
// EVOL_AGENTS_OUT lets the tests work on a scratch directory; the package always uses its own assets/.
export const OUT = process.env.EVOL_AGENTS_OUT ?? join(root, "assets", "evol-agents");
export const LOCALES = ["en", "es"];

export function expectedFiles() {
	const registry = loadDisciplines();
	const files = new Map();
	for (const locale of LOCALES) {
		const translator = translatorFromEnv({ env: {}, configured: locale });
		for (const agent of generateAgents(registry.all(), undefined, translator)) files.set(`${locale}/${agent.file}`, agent.content);
	}
	return files;
}

function onDisk() {
	const found = new Set();
	if (!existsSync(OUT)) return found;
	for (const locale of readdirSync(OUT)) {
		const dir = join(OUT, locale);
		for (const file of readdirSync(dir)) found.add(`${locale}/${file}`);
	}
	return found;
}

const mode = process.argv.includes("--write") ? "write" : process.argv.includes("--check") ? "check" : undefined;
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
	if (!mode) {
		console.error("usage: build-evol-agents.mjs --write | --check");
		process.exit(2);
	}
	const expected = expectedFiles();
	const present = onDisk();
	if (mode === "write") {
		for (const extra of [...present].filter((f) => !expected.has(f))) rmSync(join(OUT, extra));
		for (const [file, content] of expected) {
			mkdirSync(join(OUT, file.split("/")[0]), { recursive: true });
			writeFileSync(join(OUT, file), content);
		}
		console.log(`evol agents generated (${expected.size} files, ${LOCALES.length} languages)`);
	} else {
		const problems = [];
		for (const [file, content] of expected) {
			if (!present.has(file)) problems.push(`missing: ${file}`);
			else if (readFileSync(join(OUT, file), "utf8") !== content) problems.push(`out of date: ${file}`);
		}
		for (const extra of present) if (!expected.has(extra)) problems.push(`extra: ${extra}`);
		if (problems.length > 0) {
			console.error(`evol agents do not match the generator (${problems.length}):\n${problems.slice(0, 20).join("\n")}\nRun: node scripts/build-evol-agents.mjs --write`);
			process.exit(1);
		}
		console.log(`evol agents match the generator (${expected.size} files, ${LOCALES.length} languages)`);
	}
}
