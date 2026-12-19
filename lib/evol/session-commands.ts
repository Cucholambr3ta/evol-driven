// The session commands of the person (E7, T3) and the session summary (T4). Pi-free: the extension only wires them.
// `/evol-status` and `/evol-memoria` run the same CLI commands as the terminal, so there is one implementation of each.
// `/evol-checkpoint` and `/evol-handoff` write a Log entry of the active working document: they are typed by the person.
// None of these can approve a phase or advance the pipeline; those are `evol-driven approve` and `evol-driven next`.
import { runEvolCommand } from "./cli.ts";
import type { CliIo } from "./cli.ts";
import { gitState, recordCheckpoint, resume } from "./continuity.ts";
import { READ_ONLY_TOOLS } from "./code-tools.ts";
import { UserError } from "./errors.ts";
import { t } from "./i18n.ts";
import { memoryStatus } from "./memory/sync.ts";
import { prerequisites } from "./orchestration.ts";
import { findProjectRoot } from "./paths.ts";
import { loadContext } from "./pipeline.ts";
import { codeIntelPipelineProviders } from "./providers.ts";
import { renderStatusLine, statusReport } from "./status.ts";
import { readActive } from "./work-doc.ts";

export const SESSION_COMMANDS = ["evol", "evol-status", "evol-fase", "evol-impacto", "evol-memoria", "evol-checkpoint", "evol-handoff"] as const;
export type SessionCommand = (typeof SESSION_COMMANDS)[number];

/** What the extension needs to know to run a command: where the session is and which environment it has. */
export interface SessionScope {
	cwd: string;
	env: NodeJS.ProcessEnv;
	user?: string;
}

function root(scope: SessionScope): string {
	const found = findProjectRoot(scope.cwd);
	if (found === null) throw new UserError("cli.no_project", { cwd: scope.cwd });
	return found;
}

/** The CLI commands, run with captured output: the same text the terminal shows. */
async function viaCli(command: string, scope: SessionScope): Promise<string[]> {
	const lines: string[] = [];
	const io: CliIo = {
		interactive: false,
		ask: () => Promise.reject(new UserError("error.not_interactive")),
		out: (line) => void lines.push(line),
		err: (line) => void lines.push(line),
		cwd: scope.cwd,
		env: scope.env,
		user: scope.user ?? "person",
	};
	await runEvolCommand([command], io);
	return lines;
}

export const helpLines = (): string[] => [
	t("cmd.help.title"),
	...SESSION_COMMANDS.filter((name) => name !== "evol").map((name) => `  /${name} — ${t(`cmd.help.${name.replace("evol-", "")}`)}`),
	t("cmd.help.human"),
];

/** Runs one session command and returns the lines to show. Errors meant for people are UserErrors. */
export async function runSessionCommand(name: SessionCommand, args: string, scope: SessionScope): Promise<string[]> {
	switch (name) {
		case "evol":
			return helpLines();
		case "evol-status":
			return viaCli("status", scope);
		case "evol-memoria":
			return viaCli("memoria", scope);
		case "evol-fase": {
			const ctx = loadContext(root(scope), { providers: codeIntelPipelineProviders });
			const missing = prerequisites(ctx).faltan;
			const status = await viaCli("status", scope);
			if (missing.length === 0) return [...status, t("cmd.fase.ready")];
			return [...status, t("cmd.fase.missing", { count: missing.length }), ...missing.map((m) => `  - ${m.modulo}/${m.disciplina}: ${m.artefacto} (${m.detalle})`)];
		}
		case "evol-impacto": {
			const query = args.trim();
			if (query === "") throw new UserError("cmd.impact.usage");
			const ctx = loadContext(root(scope), { providers: codeIntelPipelineProviders });
			const result = await READ_ONLY_TOOLS.evol_impact.run({ query }, ctx);
			if (result.dependents.length === 0) return [t("cmd.impact.none", { name: result.target.name })];
			return [
				t("cmd.impact.header", { name: result.target.name, file: result.target.file, count: result.dependents.length }),
				...result.dependents.map((d) => `  ${"  ".repeat(Math.max(0, d.depth - 1))}${d.via} ${d.name} (${d.file}:${d.line})`),
			];
		}
		case "evol-checkpoint":
		case "evol-handoff": {
			const dir = root(scope);
			const active = readActive(dir);
			if (!active) throw new UserError("cmd.checkpoint.no_work");
			const ctx = loadContext(dir, { providers: codeIntelPipelineProviders });
			const line = recordCheckpoint(ctx, active.id, { nota: args, traspaso: name === "evol-handoff" });
			return [t("cmd.checkpoint.done", { id: active.id }), line];
		}
	}
}

/**
 * What a new session shows first: the pipeline state, the active work and the memory waiting to be sent. It informs
 * and grants nothing: no permission changes and no tool is enabled by it. Empty outside an evol project.
 */
export function sessionSummary(cwd: string): string[] {
	const dir = findProjectRoot(cwd);
	if (dir === null) return [];
	const lines: string[] = [];
	try {
		lines.push(renderStatusLine(statusReport(loadContext(dir, { providers: codeIntelPipelineProviders }))));
		const handoff = resume(dir);
		if (handoff.trabajo) lines.push(t("cmd.summary.work", { id: handoff.trabajo.id, state: handoff.trabajo.estado }));
		const memory = memoryStatus(dir);
		const waiting = memory.byState.pendiente + memory.byState["enviado-no-verificado"];
		if (waiting > 0) lines.push(t("cmd.summary.memory", { count: waiting }));
		const git = gitState(dir);
		if (git && git.totalSinCommit > 0) lines.push(t("cmd.summary.git", { count: git.totalSinCommit }));
	} catch (error) {
		// a broken project must not stop the session from starting: say so and go on
		if (!(error instanceof UserError)) throw error;
		lines.push(error.message);
	}
	return lines;
}
