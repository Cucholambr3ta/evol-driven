// Where the skills machinery keeps things (D14, D27, D40). The library (the skills themselves) is user-level and
// readable by the agent; everything that decides trust lives in the controller directory, which is outside the
// workspace and the agent's sandbox: approvals, quarantined copies, audit reports and reader trust.
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { controllerDir } from "../paths.ts";

export interface SkillsPaths {
	/** One folder per skill (a "unit": all its language variants and files). */
	library: string;
	/** Controller-owned state: `approvals.jsonl`, `quarantine/`, `reader-trust.json`. */
	state: string;
	/** User configuration (`auditor.json`). */
	config: string;
}

export function userConfigDir(env: NodeJS.ProcessEnv = process.env): string {
	if (env["EVOL_DRIVEN_CONFIG_DIR"]) return resolve(env["EVOL_DRIVEN_CONFIG_DIR"]);
	const xdg = env["XDG_CONFIG_HOME"];
	return join(xdg ? resolve(xdg) : join(homedir(), ".config"), "evol-driven");
}

export function defaultSkillsPaths(env: NodeJS.ProcessEnv = process.env): SkillsPaths {
	const config = userConfigDir(env);
	return {
		library: env["EVOL_DRIVEN_SKILLS_DIR"] ? resolve(env["EVOL_DRIVEN_SKILLS_DIR"]) : join(config, "skills"),
		state: join(controllerDir(env), "skills"),
		config,
	};
}

export const quarantineRoot = (paths: SkillsPaths): string => join(paths.state, "quarantine");
export const snapshotBase = (paths: SkillsPaths, huella: string): string => join(quarantineRoot(paths), huella.slice(0, 16));
export const approvalsFile = (paths: SkillsPaths): string => join(paths.state, "approvals.jsonl");
export const readerTrustFile = (paths: SkillsPaths): string => join(paths.state, "reader-trust.json");
export const auditorConfigPath = (paths: SkillsPaths): string => join(paths.config, "auditor.json");
