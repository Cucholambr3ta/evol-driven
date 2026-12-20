// Every external program the product runs (security scanners, Graphviz, WordCraft…) goes through here (E4c, D8).
// The limits are the same for all of them: no shell, a time limit, a cap on what they may print, and a minimal
// environment, so a tool never receives tokens the project's shell happens to have and never runs for ever.
import { execFile, spawnSync } from "node:child_process";
import { t } from "./i18n.ts";

export interface BoundedOptions {
	cwd?: string;
	/** The run is killed after this long. */
	timeoutMs: number;
	/** Standard output and error are each capped at this many bytes; going over kills the run. */
	maxOutputBytes: number;
	/** Added to the minimal environment; never the whole environment of the parent. */
	env?: Record<string, string>;
	/** Pass the proxy and certificate variables (for tools that need the network). */
	network?: boolean;
}

export interface BoundedResult {
	/** Exit code, or null when the program did not exit by itself (killed, did not start). */
	status: number | null;
	stdout: string;
	stderr: string;
	/** Translated reason when the run did not complete normally: it did not start, timed out or printed too much. */
	error?: string;
	timedOut: boolean;
	truncated: boolean;
}

export const DEFAULT_TIMEOUT_MS = 300_000;
export const DEFAULT_MAX_OUTPUT = 64 * 1024 * 1024;

const BASE_ENV = ["PATH", "HOME", "LANG", "LC_ALL", "LC_CTYPE", "TMPDIR", "TERM", "XDG_CACHE_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "SystemRoot"];
const NETWORK_ENV = ["HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR"];

/** The only environment a program receives: a short list of harmless variables plus what the caller adds. */
export function minimalEnv(options: Pick<BoundedOptions, "env" | "network"> = {}, parent: NodeJS.ProcessEnv = process.env): Record<string, string> {
	const env: Record<string, string> = {};
	for (const name of [...BASE_ENV, ...(options.network ? NETWORK_ENV : [])]) {
		const value = parent[name];
		if (value !== undefined) env[name] = value;
	}
	return { ...env, ...options.env };
}

function describe(error: NodeJS.ErrnoException | null | undefined, signal: string | null): Pick<BoundedResult, "error" | "timedOut" | "truncated"> {
	if (!error) return { timedOut: false, truncated: false };
	switch (error.code) {
		case "ETIMEDOUT":
			return { error: t("process.timeout"), timedOut: true, truncated: false };
		case "ENOBUFS":
			return { error: t("process.output_limit"), timedOut: false, truncated: true };
		case "ENOENT":
			return { error: t("process.not_found"), timedOut: false, truncated: false };
		default:
			return { error: t("process.failed", { detail: signal ?? error.code ?? error.message.split("\n")[0] ?? "" }), timedOut: false, truncated: false };
	}
}

function options(o: BoundedOptions) {
	return {
		...(o.cwd ? { cwd: o.cwd } : {}),
		encoding: "utf8" as const,
		timeout: o.timeoutMs,
		maxBuffer: o.maxOutputBytes,
		killSignal: "SIGKILL" as const,
		shell: false,
		windowsHide: true,
		env: minimalEnv(o),
	};
}

/**
 * Windows cannot execute a script through its first line, and `.cmd` files need a shell, which is never used here.
 * A tool that is a Node script (`.js`, `.mjs`, `.cjs`) or a POSIX shell script (`.sh`) is therefore run through its
 * interpreter; every other file is run as it is. Other systems run the file itself.
 */
export function launcher(bin: string, args: string[], platform: NodeJS.Platform = process.platform): { bin: string; args: string[] } {
	if (platform !== "win32") return { bin, args };
	if (/\.(?:c|m)?js$/i.test(bin)) return { bin: process.execPath, args: [bin, ...args] };
	if (/\.sh$/i.test(bin)) return { bin: "sh", args: [bin, ...args] };
	return { bin, args };
}

/** Runs `bin` with `args` (never through a shell) within the limits of `o`. */
export function runBounded(program: string, programArgs: string[], o: BoundedOptions): BoundedResult {
	const { bin, args } = launcher(program, programArgs);
	const result = spawnSync(bin, args, { ...options(o), stdio: ["ignore", "pipe", "pipe"] });
	return {
		status: result.status,
		stdout: result.stdout ?? "",
		stderr: result.stderr ?? "",
		...describe(result.error as NodeJS.ErrnoException | undefined, result.signal),
	};
}

/** The same, without blocking: used to ask several tools for their version at once. */
export function runBoundedAsync(program: string, programArgs: string[], o: BoundedOptions): Promise<BoundedResult> {
	const { bin, args } = launcher(program, programArgs);
	return new Promise((resolve) => {
		const child = execFile(bin, args, options(o), (error, stdout, stderr) => {
			const e = error as (NodeJS.ErrnoException & { killed?: boolean; signal?: string }) | null;
			// a number is the exit code; anything else is the program not completing (timeout, too much output, not found)
			const exitCode = e && typeof e.code === "number" ? (e.code as number) : 0;
			let kind: string | undefined;
			if (e && typeof e.code !== "number") kind = e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "ENOBUFS" : e.killed ? "ETIMEDOUT" : e.code;
			resolve({
				status: e && typeof e.code !== "number" ? null : exitCode,
				stdout: stdout ?? "",
				stderr: stderr ?? "",
				...(e && kind ? describe(Object.assign(new Error(e.message), { code: kind }), e.signal ?? null) : { timedOut: false, truncated: false }),
			});
		});
		child.stdin?.end();
	});
}
