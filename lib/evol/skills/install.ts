// Installing a skill is making it visible to Pi: a symbolic link in a skills folder that the skill registry already
// scans (`<project>/.pi/skills`, `<agent home>/skills`). It is only allowed for an approved skill, and the link points
// at the audited read-only copy in the controller's quarantine (not at the editable library folder), so what Pi reads
// is what was approved. Targets for other agents/IDEs are out of scope (D1).
import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import type { Locale } from "../../i18n/index.ts";
import { UserError } from "../errors.ts";
import { quarantineRoot, type SkillsPaths } from "./dirs.ts";
import { resolveApprovedSkills } from "./registry.ts";

export type Scope = "proyecto" | "global";

/** The Pi agent home: the same resolution the launcher uses (GENTLE_PI_AGENT_HOME, PI_CODING_AGENT_DIR, ~/.pi/agent). */
export function agentHome(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
	return env["GENTLE_PI_AGENT_HOME"] || env["PI_CODING_AGENT_DIR"] || join(home, ".pi", "agent");
}

export function skillsFolder(scope: Scope, projectRoot: string | null, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string | null {
	if (scope === "global") return join(agentHome(env, home), "skills");
	return projectRoot === null ? null : join(projectRoot, ".pi", "skills");
}

export interface InstallOutcome {
	skill: string;
	carpeta: string;
	resultado: "instalada" | "sin-cambios" | "reemplazada" | "no-aplica" | "existe" | "rechazada";
	/** Catalog key with the reason, when there is one. */
	codigo?: string;
	params?: Record<string, string | number>;
}

function linkTarget(path: string): string | null {
	try {
		return lstatSync(path).isSymbolicLink() ? resolve(dirname(path), readlinkSync(path)) : null;
	} catch {
		return null;
	}
}

export interface InstallOptions {
	paths: SkillsPaths;
	name: string;
	locale: Locale;
	scope: Scope;
	projectRoot: string | null;
	/** Replace what is there instead of leaving it; a real folder is moved aside, never deleted. */
	replace?: boolean;
	env?: NodeJS.ProcessEnv;
	home?: string;
	/** The standing approvals, when the caller already computed them (installing many skills in a row). */
	resolved?: ReturnType<typeof resolveApprovedSkills>;
}

export function installSkill(opts: InstallOptions): InstallOutcome {
	const folder = skillsFolder(opts.scope, opts.projectRoot, opts.env, opts.home);
	if (folder === null) return { skill: opts.name, carpeta: "", resultado: "no-aplica", codigo: "skills.install.no_project" };
	const { loadable, refused } = opts.resolved ?? resolveApprovedSkills(opts.paths, opts.locale);
	const found = loadable.find((s) => s.id === opts.name);
	if (!found) {
		const why = refused.find((r) => r.id === opts.name);
		return { skill: opts.name, carpeta: folder, resultado: "rechazada", codigo: why ? "skills.install.not_approved" : "skills.install.unknown", params: { skill: opts.name, state: why?.estado ?? "?" } };
	}
	const link = join(folder, opts.name);
	const present = existsSync(link) || linkTarget(link) !== null;
	if (present && linkTarget(link) === found.path) return { skill: opts.name, carpeta: folder, resultado: "sin-cambios" };
	if (present && !opts.replace) return { skill: opts.name, carpeta: folder, resultado: "existe", codigo: "skills.install.exists", params: { link } };
	mkdirSync(folder, { recursive: true });
	if (present) {
		if (linkTarget(link) !== null) rmSync(link);
		else renameSync(link, join(folder, `.${opts.name}.previous-${Date.now()}`));
	}
	symlinkSync(found.path, link, "dir");
	return { skill: opts.name, carpeta: folder, resultado: present ? "reemplazada" : "instalada" };
}

export interface InstalledRow {
	carpeta: string;
	skill: string;
	/** `vigente`: the link points at an audited copy that still has a standing approval. */
	estado: "vigente" | "obsoleta";
}

/** The links in the skills folder that point into the quarantine, and whether their approval still stands. */
export function installedSkills(paths: SkillsPaths, scope: Scope, projectRoot: string | null, locale: Locale, env?: NodeJS.ProcessEnv, home?: string): InstalledRow[] {
	const folder = skillsFolder(scope, projectRoot, env, home);
	if (folder === null || !existsSync(folder)) return [];
	const root = resolve(quarantineRoot(paths));
	const standing = new Map(resolveApprovedSkills(paths, locale).loadable.map((s) => [s.id, s.path]));
	const rows: InstalledRow[] = [];
	for (const name of readdirSync(folder).sort()) {
		const target = linkTarget(join(folder, name));
		if (target === null || !target.startsWith(root + sep)) continue;
		rows.push({ carpeta: folder, skill: name, estado: standing.get(name) === target ? "vigente" : "obsoleta" });
	}
	return rows;
}

/** Removes the link `install` made; a real folder, or a link somebody else made, is left exactly as it is. */
export function uninstallSkill(opts: { paths: SkillsPaths; name: string; scope: Scope; projectRoot: string | null; env?: NodeJS.ProcessEnv; home?: string }): { resultado: "quitada" | "no-instalada" | "ajena" | "no-aplica"; carpeta: string } {
	const folder = skillsFolder(opts.scope, opts.projectRoot, opts.env, opts.home);
	if (folder === null) return { resultado: "no-aplica", carpeta: "" };
	const link = join(folder, opts.name);
	const target = linkTarget(link);
	if (target === null) return { resultado: existsSync(link) ? "ajena" : "no-instalada", carpeta: folder };
	if (!target.startsWith(resolve(quarantineRoot(opts.paths)) + sep)) return { resultado: "ajena", carpeta: folder };
	rmSync(link);
	return { resultado: "quitada", carpeta: folder };
}

export function requireName(name: string | undefined, usage: string): string {
	if (!name) throw new UserError("cli.usage", { usage });
	return name;
}
