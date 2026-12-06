// Protected mode (D38-D40, D54): the agent runs inside an OS sandbox and the trusted controller stays outside.
// It exists only on Linux (bubblewrap with unprivileged user namespaces). Elsewhere, and on Linux without those
// requirements, agentic cycles fail closed: no degraded mode, a clear message instead (T30).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { UserError } from "./errors.ts";
import { t } from "./i18n.ts";

export interface ProtectedSupport {
	ok: boolean;
	/** Catalog key (protected.reason.*) when not ok. */
	reason?: string;
	params?: Record<string, string | number>;
}

export interface ProtectedProbe {
	platform: NodeJS.Platform;
	env: NodeJS.ProcessEnv;
	/** Whether `bwrap` can create an unprivileged user namespace here. Injected so tests do not need bubblewrap. */
	canUnshareUser?: (bwrap: string) => boolean;
	readText?: (path: string) => string | undefined;
}

export function findOnPath(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
	for (const dir of (env["PATH"] ?? "").split(delimiter)) {
		if (dir === "") continue;
		const candidate = join(dir, name);
		if (existsSync(candidate)) return candidate;
	}
	return undefined;
}

function defaultCanUnshareUser(bwrap: string): boolean {
	const probe = spawnSync(bwrap, ["--unshare-user", "--ro-bind", "/", "/", "true"], { stdio: "ignore", timeout: 10_000 });
	return probe.status === 0;
}

function defaultReadText(path: string): string | undefined {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return undefined;
	}
}

/** Can this machine run an agentic cycle with the gate's protection? Never throws; `doctor` prints the answer. */
export function protectedModeSupport(probe: ProtectedProbe = { platform: process.platform, env: process.env }): ProtectedSupport {
	if (probe.platform !== "linux") return { ok: false, reason: "protected.reason.platform", params: { platform: probe.platform } };
	const bwrap = findOnPath("bwrap", probe.env);
	if (!bwrap) return { ok: false, reason: "protected.reason.no_bwrap" };
	const read = probe.readText ?? defaultReadText;
	const clone = read("/proc/sys/kernel/unprivileged_userns_clone")?.trim();
	const max = read("/proc/sys/user/max_user_namespaces")?.trim();
	if (clone === "0" || max === "0") return { ok: false, reason: "protected.reason.no_userns" };
	if (!(probe.canUnshareUser ?? defaultCanUnshareUser)(bwrap)) return { ok: false, reason: "protected.reason.no_userns" };
	return { ok: true };
}

/** Refuses an agentic cycle that cannot be protected. Non-agentic commands never call this (D39). */
export function assertProtectedCycle(probe?: ProtectedProbe): void {
	const support = protectedModeSupport(probe);
	if (!support.ok) throw new UserError("protected.refused", { reason: t(support.reason as string, support.params ?? {}) });
}

export interface SandboxPlan {
	workspace: string;
	/** The controller's directory (keys, anchors, locks). It is never visible inside the sandbox. */
	controllerDir: string;
	/** Directories of the agent's own home that must stay writable (sessions, caches), if any. */
	writable?: string[];
	/** The command to run inside, as argv. */
	command: string[];
}

/**
 * bubblewrap arguments for an agent. The whole filesystem is read-only; the workspace is writable, except the
 * files that decide what is verified and approved, which stay read-only inside it; the controller's directory is
 * hidden under an empty tmpfs; the network is shared (D52).
 */
export function sandboxArguments(plan: SandboxPlan): string[] {
	const workspace = resolve(plan.workspace);
	const args = [
		"--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--die-with-parent", "--new-session",
		"--ro-bind", "/", "/",
		"--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp",
		"--tmpfs", resolve(plan.controllerDir),
		"--bind", workspace, workspace,
	];
	for (const dir of plan.writable ?? []) args.push("--bind", resolve(dir), resolve(dir));
	// Inside the writable workspace, what steers the gate becomes read-only for the agent (D43, RN1).
	for (const protectedPath of ["evol.config.json", ".evol/gate-log.jsonl", ".evol/state.json", ".pi/extensions"]) {
		const absolute = join(workspace, protectedPath);
		if (existsSync(absolute)) args.push("--ro-bind", absolute, absolute);
	}
	args.push("--chdir", workspace, "--", ...plan.command);
	return args;
}

/**
 * T31: the native review binary runs only inside the controller's sandbox. Without protected mode the review is
 * disabled, never run unprotected.
 */
export function reviewBinaryMayRun(insideSandbox: boolean, probe?: ProtectedProbe): boolean {
	return insideSandbox && protectedModeSupport(probe).ok;
}
