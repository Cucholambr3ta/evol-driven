// External tools (D8): optional, detected at run time, never packaged or installed on their own. When one is
// missing the function that needs it fails with a clear message; nothing changes behaviour by itself.
import { accessSync, constants } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { UserError } from "./errors.ts";
import { t } from "./i18n.ts";

export type ToolName =
	| "gitleaks"
	| "semgrep"
	| "npm"
	| "pip-audit"
	| "osv-scanner"
	| "bandit"
	| "shellcheck"
	| "guarddog"
	| "trivy"
	| "checkov"
	| "syft"
	| "reuse"
	| "schemathesis"
	| "zaproxy"
	| "testssl"
	| "dot"
	| "vectorcraft-cli"
	| "wordcraft-cli";

/** Where to get each tool. Package names and addresses, not translated; `npm` ships with Node.js. */
export const INSTALL_HINT: Record<ToolName, string> = {
	gitleaks: "gitleaks (https://github.com/gitleaks/gitleaks)",
	semgrep: "semgrep (https://semgrep.dev/docs/getting-started)",
	npm: "npm (https://nodejs.org)",
	"pip-audit": "pip-audit (https://pypi.org/project/pip-audit)",
	"osv-scanner": "osv-scanner (https://google.github.io/osv-scanner)",
	bandit: "bandit (https://bandit.readthedocs.io)",
	shellcheck: "shellcheck (https://www.shellcheck.net)",
	guarddog: "guarddog (https://github.com/DataDog/guarddog)",
	trivy: "trivy (https://trivy.dev)",
	checkov: "checkov (https://www.checkov.io)",
	syft: "syft (https://github.com/anchore/syft)",
	reuse: "reuse (https://reuse.software)",
	schemathesis: "schemathesis (https://schemathesis.readthedocs.io)",
	zaproxy: "zaproxy (https://www.zaproxy.org)",
	testssl: "testssl.sh (https://testssl.sh)",
	dot: "Graphviz (https://graphviz.org)",
	"vectorcraft-cli": "VectorCraft (vectorcraft-cli, ArtCraft)",
	"wordcraft-cli": "WordCraft (wordcraft-cli, ArtCraft)",
};

/**
 * Where a tool really lives when it is not `<name>` on the PATH. ZAP's own launcher script takes arguments;
 * the `zaproxy` wrapper some distributions ship opens the desktop application and drops them.
 */
const LOCATIONS: Partial<Record<ToolName, string[]>> = {
	testssl: ["testssl", "testssl.sh"],
	zaproxy: ["/usr/share/zaproxy/zap.sh", "/usr/share/webapps/zaproxy/zap.sh", "zap.sh"],
};

/** `EVOL_DRIVEN_TOOL_<NAME>` points a tool to a binary of the person's choosing (an empty value means «not installed»). */
export const toolEnvName = (name: ToolName): string => `EVOL_DRIVEN_TOOL_${name.toUpperCase().replaceAll("-", "_")}`;

export function toolPath(name: ToolName, env: NodeJS.ProcessEnv = process.env): string | null {
	const override = env[toolEnvName(name)];
	const candidates: string[] =
		override !== undefined
			? override === ""
				? []
				: [override]
			: (LOCATIONS[name] ?? [name]).flatMap((n) => (isAbsolute(n) ? [n] : (env["PATH"] ?? "").split(delimiter).filter((d) => d !== "").map((d) => join(d, n))));
	// Windows finds a program by its extension (PATHEXT): `gitleaks` is `gitleaks.exe`
	if (override === undefined && process.platform === "win32") {
		const extensions = (env["PATHEXT"] ?? ".EXE").split(";").filter((e) => e.toLowerCase() === ".exe");
		for (const candidate of [...candidates]) for (const e of extensions) candidates.push(candidate + e.toLowerCase());
	}
	for (const candidate of candidates) {
		try {
			accessSync(candidate, constants.X_OK);
			return candidate;
		} catch {
			/* try the next one */
		}
	}
	return null;
}

/** «<tool> is not installed» with where to get it: the message every caller shows when a tool is missing. */
export const missingMessage = (name: ToolName): string => t("tools.missing", { hint: INSTALL_HINT[name] });

/** Raised by functions that cannot do their job without a tool (reports, diagrams); the message says what to install. */
export class ToolUnavailableError extends UserError {
	tool: string;
	constructor(tool: string, how: string) {
		super("tools.unavailable", { tool, how });
		this.name = "ToolUnavailableError";
		this.tool = tool;
	}
}
