// What the unified setup and doctor (E10) look for, as data. External tools are optional and detected at run time
// (D8): nothing here installs anything. A tool that installs into the person's own folder can be offered, always
// asking first; anything that needs administrator rights is only described, never run. MemPalace is not here (D0).
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

export type Need = "obligatoria" | "recomendada" | "opcional";

/** How a tool can be obtained: a command for the person's own folder (never sudo), or a page that says how. */
export type Install = { tipo: "usuario"; argv: string[] } | { tipo: "manual"; url: string };

export interface Component {
	id: string;
	/** The executable looked for on the PATH (and in `~/.local/bin`, where `uv tool` installs). */
	bin: string;
	/** Catalog key that says what the tool is for. */
	uso: string;
	/** `obligatoria` means the function that uses it refuses to run without it; it never means the product needs it. */
	necesidad: Need;
	instalar: Install;
}

export const COMPONENTS: readonly Component[] = [
	{ id: "git", bin: "git", uso: "setup.tool.git", necesidad: "recomendada", instalar: { tipo: "manual", url: "https://git-scm.com/downloads" } },
	{ id: "uv", bin: "uv", uso: "setup.tool.uv", necesidad: "recomendada", instalar: { tipo: "manual", url: "https://docs.astral.sh/uv/getting-started/installation" } },
	{ id: "semgrep", bin: "semgrep", uso: "setup.tool.semgrep", necesidad: "obligatoria", instalar: { tipo: "usuario", argv: ["uv", "tool", "install", "semgrep==1.182.0"] } },
	{ id: "gitleaks", bin: "gitleaks", uso: "setup.tool.gitleaks", necesidad: "obligatoria", instalar: { tipo: "manual", url: "https://github.com/gitleaks/gitleaks" } },
	{ id: "graphviz", bin: "dot", uso: "setup.tool.graphviz", necesidad: "recomendada", instalar: { tipo: "manual", url: "https://graphviz.org/download" } },
	{ id: "bandit", bin: "bandit", uso: "setup.tool.bandit", necesidad: "opcional", instalar: { tipo: "usuario", argv: ["uv", "tool", "install", "bandit"] } },
	{ id: "shellcheck", bin: "shellcheck", uso: "setup.tool.shellcheck", necesidad: "opcional", instalar: { tipo: "manual", url: "https://www.shellcheck.net" } },
	{ id: "guarddog", bin: "guarddog", uso: "setup.tool.guarddog", necesidad: "opcional", instalar: { tipo: "usuario", argv: ["uv", "tool", "install", "guarddog==3.2.0"] } },
	{ id: "osv-scanner", bin: "osv-scanner", uso: "setup.tool.osv_scanner", necesidad: "opcional", instalar: { tipo: "manual", url: "https://google.github.io/osv-scanner" } },
	{ id: "promptfoo", bin: "promptfoo", uso: "setup.tool.promptfoo", necesidad: "opcional", instalar: { tipo: "manual", url: "https://github.com/promptfoo/promptfoo" } },
];

const envName = (id: string): string => `EVOL_DRIVEN_TOOL_${id.toUpperCase().replaceAll("-", "_")}`;

/** Where the tool is, or null. Tests point a tool to a stub with EVOL_DRIVEN_TOOL_<ID> (empty = not installed). */
export function findTool(c: Pick<Component, "id" | "bin">, home: string = homedir(), env: NodeJS.ProcessEnv = process.env): string | null {
	const override = env[envName(c.id)];
	const candidates = override !== undefined ? (override === "" ? [] : [override]) : [...(env["PATH"] ?? "").split(delimiter), join(home, ".local", "bin")].map((d) => join(d, c.bin));
	for (const candidate of candidates) {
		try {
			accessSync(candidate, constants.X_OK);
			return candidate;
		} catch {
			/* next */
		}
	}
	return null;
}

/** True when the tool exists but its folder is not on the PATH, so other programs will not find it. */
export function offPath(c: Pick<Component, "id" | "bin">, env: NodeJS.ProcessEnv = process.env): boolean {
	if (env[envName(c.id)] !== undefined) return false;
	return !(env["PATH"] ?? "").split(delimiter).some((d) => {
		try {
			accessSync(join(d, c.bin), constants.X_OK);
			return true;
		} catch {
			return false;
		}
	});
}

export interface ToolStatus {
	id: string;
	necesidad: Need;
	uso: string;
	/** Where it was found; null when it is missing. */
	ruta: string | null;
	offPath: boolean;
}

/** The state of every component, read-only: what `doctor` and the setup start from (E10). */
export function toolStatuses(components: readonly Component[] = COMPONENTS, home?: string, env?: NodeJS.ProcessEnv): ToolStatus[] {
	return components.map((c) => {
		const ruta = findTool(c, home, env);
		return { id: c.id, necesidad: c.necesidad, uso: c.uso, ruta, offPath: ruta !== null && offPath(c, env) };
	});
}
