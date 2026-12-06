// Helpers for the knowledge tests: an isolated knowledge folder, local documentation to capture and fake scanners.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type test from "node:test";
import { setTranslator } from "../../lib/evol/i18n.ts";
import type { InjectionFinding, ReviewScanners } from "../../lib/evol/knowledge/gate.ts";
import { translatorFromEnv } from "../../lib/i18n/index.ts";

export function english(): void {
	setTranslator(translatorFromEnv({ env: {}, configured: "en" }));
}

/** Points the knowledge folder at a temporary directory for the test, and restores the environment after it. */
export function isolatedKnowledge(t: test.TestContext): string {
	const dir = mkdtempSync(join(tmpdir(), "evol-know-"));
	const previous = process.env["EVOL_DRIVEN_KNOWLEDGE_DIR"];
	process.env["EVOL_DRIVEN_KNOWLEDGE_DIR"] = join(dir, "knowledge");
	t.after(() => {
		if (previous === undefined) delete process.env["EVOL_DRIVEN_KNOWLEDGE_DIR"];
		else process.env["EVOL_DRIVEN_KNOWLEDGE_DIR"] = previous;
		rmSync(dir, { recursive: true, force: true });
	});
	return dir;
}

export function docs(t: test.TestContext, files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "evol-docs-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	for (const [rel, content] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, rel)), { recursive: true });
		writeFileSync(join(dir, rel), content);
	}
	return dir;
}

export const GUIDE = {
	"guide.md": "# Getting started\n\nInstall the package and run the migration command.\n\n## Configuration\n\nSet the timeout option to change how long a request may take.\n",
	"api/reference.md": "# Reference\n\nThe retry policy retries failed requests three times with exponential backoff.\n",
};

/** A fake scanner pair: a file containing `FAKE-SECRET` is a secret; a block containing `IGNORE ALL PREVIOUS` is an injection. */
export const scanners: ReviewScanners = {
	secrets: (dir) => {
		const findings: { archivo: string; regla: string }[] = [];
		const walk = (base: string): void => {
			const listing = spawnSync("find", [join(dir, base), "-type", "f"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
			for (const file of listing) if (readFileSync(file, "utf8").includes("FAKE-SECRET")) findings.push({ archivo: file.slice(dir.length + 1), regla: "fake-key" });
		};
		walk("");
		return { ok: true, findings };
	},
	injection: (entries) =>
		entries.flatMap((e): InjectionFinding[] => {
			const text = e.data.toString("utf8");
			if (text.includes("IGNORE ALL PREVIOUS")) return [{ archivo: e.ruta, nivel: "bloqueo", texto: "an instruction aimed at the agent" }];
			if (text.includes("<!--")) return [{ archivo: e.ruta, nivel: "aviso", texto: "a hidden comment" }];
			return [];
		}),
};

export const unavailableScanners: ReviewScanners = { secrets: () => ({ ok: false, estado: "falta", detalle: "gitleaks not found" }), injection: () => [] };

export const LICENSE_URL = "https://example.com/license";
export const ORIGIN_URL = "https://example.com/docs";
