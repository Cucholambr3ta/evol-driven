// D51: one Engram project per evol project, named from the project's UUID (no names, no paths). The separation is by
// name, not by permission (D41); `doctor` fails when the file is missing or two projects share a name.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const engramProjectName = (projectId: string): string => `evol-${projectId}`;

const configPath = (root: string) => join(root, ".engram", "config.json");

export function readEngramProject(root: string): string | undefined {
	try {
		const parsed = JSON.parse(readFileSync(configPath(root), "utf8")) as { project_name?: unknown };
		return typeof parsed.project_name === "string" ? parsed.project_name : undefined;
	} catch {
		return undefined;
	}
}

/** Writes `.engram/config.json` if absent; never overwrites a person's own file. */
export function ensureEngramProject(root: string, projectId: string): { created: boolean; project: string } {
	const existing = readEngramProject(root);
	if (existing) return { created: false, project: existing };
	mkdirSync(join(root, ".engram"), { recursive: true });
	if (existsSync(configPath(root))) {
		// An unreadable or foreign file: do not touch it, report the expected name.
		return { created: false, project: engramProjectName(projectId) };
	}
	writeFileSync(configPath(root), `${JSON.stringify({ project_name: engramProjectName(projectId) }, null, 2)}\n`);
	return { created: true, project: engramProjectName(projectId) };
}

export interface ProjectCheck {
	ok: boolean;
	/** Catalog key when not ok. */
	problem?: "memory.project.missing" | "memory.project.mismatch";
	expected: string;
	actual?: string;
}

export function checkEngramProject(root: string, projectId: string): ProjectCheck {
	const expected = engramProjectName(projectId);
	const actual = readEngramProject(root);
	if (!actual) return { ok: false, problem: "memory.project.missing", expected };
	return actual === expected ? { ok: true, expected, actual } : { ok: false, problem: "memory.project.mismatch", expected, actual };
}
