import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { artifactPaths } from "./disciplines.ts";
import type { DisciplineRegistry } from "./disciplines.ts";
import { t } from "./i18n.ts";
import { detectStack, STACKS } from "./stacks.ts";
import type { StackId } from "./stacks.ts";

/** Where projects that predate evol usually keep the documents evol expects under docs/. */
const ALTERNATIVES: Record<string, string[]> = {
	"docs/specs/SPEC.md": ["SPEC.md", "docs/SPEC.md"],
	"docs/features/FEATURES.md": ["FEATURES.md", "docs/FEATURES.md"],
	"docs/specs/DOMAIN.md": ["DOMAIN.md", "docs/DOMAIN.md"],
	"docs/specs/THREATS.md": ["THREATS.md", "docs/THREATS.md"],
	".evol/qa/QA_REPORT.md": ["QA_REPORT.md", "docs/QA_REPORT.md", "docs/qa/REPORTE_QA.md"],
};

const TEST_DISCIPLINES = ["TDD", "ATDD", "STDD"];

export interface Detection {
	rutas: Record<string, string>;
	comandos: Record<string, string>;
	notes: string[];
}

interface PackageJson {
	scripts?: Record<string, string>;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
}

function readPackage(dir: string): PackageJson | null {
	const file = join(dir, "package.json");
	if (!existsSync(file)) return null;
	try {
		return JSON.parse(readFileSync(file, "utf8")) as PackageJson;
	} catch {
		return null;
	}
}

/** Looks at an existing module and works out what has to be mapped for the disciplines to find its documents and run its tests. Read only. */
export function detectLayout(moduleDir: string, disciplinas: string[], registry: DisciplineRegistry, opts: { lenguaje?: StackId } = {}): Detection {
	const detection: Detection = { rutas: {}, comandos: {}, notes: [] };
	const wanted = artifactPaths(registry, disciplinas);
	for (const [standard, alternatives] of Object.entries(ALTERNATIVES)) {
		if (!wanted.has(standard) || existsSync(join(moduleDir, standard))) continue;
		const found = alternatives.find((alt) => existsSync(join(moduleDir, alt)));
		if (found) {
			detection.rutas[standard] = found;
			detection.notes.push(t("adopt.note.existing_document", { found, standard }));
		}
	}
	const testing = disciplinas.filter((id) => TEST_DISCIPLINES.includes(id));
	if (testing.length === 0) return detection;
	const stack = opts.lenguaje ?? detectStack(moduleDir);
	if (stack === "python" || stack === "shell") {
		const s = STACKS[stack];
		if (disciplinas.includes("TDD") && s.rutaPrueba && s.comando) {
			detection.rutas["tests/unit/*.test.ts"] = s.rutaPrueba;
			detection.comandos["TDD"] = s.comando;
		}
		detection.notes.push(t("adopt.note.language", { stack, command: s.comando ?? "", path: s.rutaPrueba ?? "" }));
	} else if (stack === "generico") {
		detection.notes.push(t("adopt.note.unknown_language"));
	} else {
		const pkg = readPackage(moduleDir);
		const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
		const script = pkg?.scripts?.["test"];
		if (!pkg) detection.notes.push(t("adopt.note.no_package"));
		else if ("vitest" in deps) detection.notes.push(t("adopt.note.vitest"));
		else if (script && !/no test specified/i.test(script)) {
			for (const id of testing) detection.comandos[id] = "npm test";
			detection.notes.push(t("adopt.note.npm_test", { ids: testing.join(", "), script }));
		} else detection.notes.push(t("adopt.note.no_test_command"));
	}
	return detection;
}
