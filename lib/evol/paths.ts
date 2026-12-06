import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const CONFIG_FILE = "evol.config.json";
export const EVOL_DIR = ".evol";
export const PACKAGE_NAME = "evol-driven";

/** Root of the installed package (where package.json, disciplines/ and templates/ live). */
export function packageRoot(): string {
	let dir = dirname(fileURLToPath(import.meta.url));
	for (;;) {
		const candidate = join(dir, "package.json");
		if (existsSync(candidate)) {
			const pkg = JSON.parse(readFileSync(candidate, "utf8")) as { name?: string };
			if (pkg.name === PACKAGE_NAME) return dir;
		}
		const parent = dirname(dir);
		if (parent === dir) throw new Error(`package root of ${PACKAGE_NAME} not found`);
		dir = parent;
	}
}

/** The only place the version is written is package.json; everything else reads it here. */
export function packageVersion(): string {
	const pkg = JSON.parse(readFileSync(join(packageRoot(), "package.json"), "utf8")) as { version: string };
	return pkg.version;
}

/**
 * Where the trusted controller keeps keys, anchors, snapshots and locks. It lives outside the workspace and
 * outside the agent's sandbox (D40/D41), so an agent cannot read keys or rewrite anchors.
 */
export function controllerDir(env: NodeJS.ProcessEnv = process.env): string {
	if (env["EVOL_DRIVEN_CONTROLLER_DIR"]) return resolve(env["EVOL_DRIVEN_CONTROLLER_DIR"]);
	const xdg = env["XDG_STATE_HOME"];
	return join(xdg ? resolve(xdg) : join(homedir(), ".local", "state"), "evol-driven", "controller");
}

/** Where evol 0.5 kept gate keys (`~/.config/evol/keys`). Read only, to adopt keys of existing projects (D20). */
export function legacyKeyDir(env: NodeJS.ProcessEnv = process.env): string {
	if (env["EVOL_CONFIG_DIR"]) return join(resolve(env["EVOL_CONFIG_DIR"]), "keys");
	const xdg = env["XDG_CONFIG_HOME"];
	return join(xdg ? resolve(xdg) : join(homedir(), ".config"), "evol", "keys");
}

/** Walks up from `start` looking for evol.config.json. */
export function findProjectRoot(start: string = process.cwd()): string | null {
	let dir = resolve(start);
	for (;;) {
		if (existsSync(join(dir, CONFIG_FILE))) return dir;
		const parent = dirname(dir);
		if (parent === dir) return null;
		dir = parent;
	}
}

export function evolPath(root: string, ...parts: string[]): string {
	return join(root, EVOL_DIR, ...parts);
}
