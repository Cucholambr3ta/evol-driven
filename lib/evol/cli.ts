// Human acts of the pipeline, as subcommands of the single `evol-driven` executable (D2, D12):
// approve, next, interrogate, disciplines, backup-key, plus status and doctor. Approving and advancing need a
// real terminal and a person typing; there is no `--yes`, no environment switch and no tool that does it (D22).
import { homedir, userInfo } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { restoreKeyBackup, writeKeyBackup } from "./backup.ts";
import { verifyGate } from "./controller.ts";
import { changeDisciplines } from "./disciplines-change.ts";
import { NotInteractiveError, UserError } from "./errors.ts";
import { installAgents } from "./agents/install.ts";
import { changeAgentSwitch, projectAgents } from "./agents/switch.ts";
import { t } from "./i18n.ts";
import { recordInterrogation } from "./interrogation.ts";
import { memoryStatus } from "./memory/sync.ts";
import { initProject } from "./init.ts";
import { findProjectRoot } from "./paths.ts";
import { isPhase } from "./phases.ts";
import { LIBRARY_COMMANDS, runLibraryCommand } from "./cli-library.ts";
import { advance, approvePhase, controllerOf, loadContext } from "./pipeline.ts";
import { defaultProbes, renderReport, reportToJson, runDoctor } from "./doctor.ts";
import { renderStatus, statusReport } from "./status.ts";

export interface CliIo {
	/** True only when both input and output are a real terminal. */
	interactive: boolean;
	ask(prompt: string, options?: { hidden?: boolean }): Promise<string>;
	out(line: string): void;
	err(line: string): void;
	cwd: string;
	env: NodeJS.ProcessEnv;
	user: string;
}

export const HUMAN_COMMANDS = ["approve", "next", "interrogate", "disciplines", "backup-key", "restore-key", "agents"] as const;
// `init` adopts a folder as a project: it creates files and the gate key but never approves or advances anything.
export const READ_COMMANDS = ["init", "status", "doctor", "memoria", ...LIBRARY_COMMANDS] as const;
export const isEvolCommand = (name: string | undefined): boolean => name !== undefined && ([...HUMAN_COMMANDS, ...READ_COMMANDS] as string[]).includes(name);

function askHidden(prompt: string): Promise<string> {
	return new Promise((resolveAnswer) => {
		const stdin = process.stdin;
		process.stdout.write(prompt);
		stdin.setRawMode(true);
		stdin.resume();
		let value = "";
		const onData = (chunk: Buffer): void => {
			for (const char of chunk.toString("utf8")) {
				if (char === "\r" || char === "\n" || char === "\u0004") {
					stdin.setRawMode(false);
					stdin.pause();
					stdin.off("data", onData);
					process.stdout.write("\n");
					resolveAnswer(value);
					return;
				}
				if (char === "\u0003") {
					stdin.setRawMode(false);
					process.stdout.write("\n");
					process.exit(130);
				}
				if (char === "\u007f") value = value.slice(0, -1);
				else value += char;
			}
		};
		stdin.on("data", onData);
	});
}

export function terminalIo(): CliIo {
	return {
		interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
		ask: (prompt, options) => {
			if (options?.hidden) return askHidden(prompt);
			const rl = createInterface({ input: process.stdin, output: process.stdout });
			return new Promise((resolveAnswer) => rl.question(prompt, (answer) => { rl.close(); resolveAnswer(answer); }));
		},
		out: (line) => process.stdout.write(`${line}\n`),
		err: (line) => process.stderr.write(`${line}\n`),
		cwd: process.cwd(),
		env: process.env,
		user: safeUser(),
	};
}

function safeUser(): string {
	try {
		return userInfo().username;
	} catch {
		return homedir();
	}
}

function requireInteractive(io: CliIo): void {
	if (!io.interactive) throw new NotInteractiveError();
}

function option(args: string[], name: string): string | undefined {
	const index = args.indexOf(name);
	return index === -1 ? undefined : args[index + 1];
}

function listOption(args: string[], name: string): string[] {
	return (option(args, name) ?? "").split(",").map((s) => s.trim()).filter((s) => s !== "");
}

function context(io: CliIo) {
	const root = findProjectRoot(io.cwd);
	if (!root) throw new UserError("cli.no_project", { cwd: io.cwd });
	const extra = io.env["EVOL_DRIVEN_CONTROLLER_DIR"] ? { controllerDir: resolve(io.env["EVOL_DRIVEN_CONTROLLER_DIR"]) } : {};
	return loadContext(root, extra);
}

async function approve(args: string[], io: CliIo): Promise<number> {
	requireInteractive(io);
	const ctx = context(io);
	const phase = args[0] ?? ctx.state.currentPhase;
	if (!isPhase(phase)) throw new UserError("cli.unknown_phase", { phase });
	const reason = option(args, "--sin-interrogar");
	const result = await approvePhase(
		ctx,
		phase,
		async (confirmed, evidence) => {
			io.out(t("gate.approval.evidence"));
			for (const [file, hash] of Object.entries(evidence)) io.out(`  ${file}  sha256:${hash}`);
			// Typing the phase name is the act: anything else, including an empty answer, approves nothing.
			const typed = (await io.ask(t("gate.approval.type_phase", { phase: confirmed }))).trim();
			if (typed !== confirmed) throw new UserError("gate.approval.not_confirmed");
			return { approver: io.user };
		},
		reason === undefined ? {} : { sinInterrogar: reason },
	);
	io.out(t("gate.approval.done", { phase, seq: result.seq, count: result.artifacts }));
	if (result.anulacion) io.out(t("gate.approval.override_recorded"));
	return 0;
}

async function next(io: CliIo): Promise<number> {
	requireInteractive(io);
	const ctx = context(io);
	const result = await advance(ctx);
	if (!result.advanced) {
		io.err(t("pipeline.cannot_advance", { phase: result.phase }));
		for (const problem of result.problems) io.err(problem);
		return 1;
	}
	io.out(result.phase === "done" ? t("pipeline.finished") : t("pipeline.advanced", { phase: result.phase }));
	return 0;
}

async function interrogate(args: string[], io: CliIo): Promise<number> {
	requireInteractive(io);
	if (!args[0]) throw new UserError("cli.usage", { usage: "evol-driven interrogate <documento>" });
	const mark = recordInterrogation(context(io), args[0], io.user);
	io.out(t("interrogation.recorded", { file: mark.documento }));
	return 0;
}

async function disciplines(args: string[], io: CliIo): Promise<number> {
	requireInteractive(io);
	const module = option(args, "--module");
	if (!module) throw new UserError("cli.usage", { usage: "evol-driven disciplines --module <m> [--enable a,b] [--disable c]" });
	const summary = await changeDisciplines(
		context(io),
		{ module, enable: listOption(args, "--enable"), disable: listOption(args, "--disable") },
		async (planned) => {
			io.out(t("change.summary", { module: planned.module, enabled: planned.enabled.join(", ") || "-", disabled: planned.disabled.join(", ") || "-" }));
			if (planned.rewoundTo) io.out(t("change.rewinds", { phase: planned.rewoundTo }));
			const typed = (await io.ask(t("change.type_module", { module: planned.module }))).trim();
			if (typed !== planned.module) throw new UserError("change.not_confirmed");
			return { approver: io.user };
		},
	);
	io.out(t("change.done", { module: summary.module }));
	return 0;
}

async function agents(args: string[], io: CliIo): Promise<number> {
	const [sub, id] = args;
	if (sub === "list") {
		const ctx = context(io);
		for (const a of projectAgents(ctx)) io.out(t("agents.list.line", { id: a.discipline, role: a.role, permission: a.permiso, state: t(a.activo ? "agents.state.on" : "agents.state.off"), tools: a.herramientas.length }));
		return 0;
	}
	if (sub === "install") {
		const result = installAgents(context(io), io.env);
		io.out(t("agents.installed", { dir: result.dir, written: result.written.length, unchanged: result.unchanged.length, removed: result.removed.length }));
		return 0;
	}
	if ((sub === "enable" || sub === "disable") && id) {
		// A person decides: it can loosen the checks of a mandatory agent (D43).
		requireInteractive(io);
		const on = sub === "enable";
		const summary = await changeAgentSwitch(context(io), id, on, async (planned) => {
			io.out(t("agent.switch.summary", { id: planned.id, state: t(on ? "agent.switch.on" : "agent.switch.off"), mandatory: planned.obligatorio ? t("agent.switch.mandatory") : "" }));
			if (planned.rewoundTo) io.out(t("agent.switch.rewinds", { phase: planned.rewoundTo }));
			if ((await io.ask(t("agent.switch.type_id", { id: planned.id }))).trim() !== planned.id) throw new UserError("agent.switch.not_confirmed");
			return { approver: io.user };
		});
		io.out(t("agent.switch.done", { id: summary.id, state: t(on ? "agent.switch.on" : "agent.switch.off") }));
		return 0;
	}
	throw new UserError("agents.usage");
}

async function backupKey(args: string[], io: CliIo): Promise<number> {
	requireInteractive(io);
	if (!args[0]) throw new UserError("cli.usage", { usage: "evol-driven backup-key <destino>" });
	const ctx = context(io);
	// no key is created here: a copy of a key that is missing would be a copy of nothing (restore-key puts it back)
	const first = await io.ask(t("backup.passphrase"), { hidden: true });
	const second = await io.ask(t("backup.passphrase_again"), { hidden: true });
	if (first !== second) throw new UserError("backup.passphrase_mismatch");
	writeKeyBackup(controllerOf(ctx), resolve(io.cwd, args[0]), first);
	io.out(t("backup.written", { path: resolve(io.cwd, args[0]) }));
	return 0;
}

/** Puts the key back from an encrypted copy, then says whether it opens the project's signed gate log. */
async function restoreKey(args: string[], io: CliIo): Promise<number> {
	requireInteractive(io);
	if (!args[0]) throw new UserError("cli.usage", { usage: "evol-driven restore-key <copia>" });
	const ctx = context(io);
	const controller = controllerOf(ctx);
	const passphrase = await io.ask(t("backup.restore_passphrase"), { hidden: true });
	restoreKeyBackup(controller, resolve(io.cwd, args[0]), passphrase);
	io.out(t("backup.restored"));
	const gate = verifyGate(controller, { readOnly: true });
	if (gate.ok) {
		io.out(t("backup.restored_gate_ok", { entries: gate.entries }));
		return 0;
	}
	io.err(t("backup.restored_gate_failed", { reason: t(gate.reason) }));
	return 1;
}

async function doctor(args: string[], io: CliIo): Promise<number> {
	const report = await runDoctor(defaultProbes(io.cwd, io.env));
	if (args.includes("--json")) io.out(reportToJson(report));
	else for (const line of renderReport(report)) io.out(line);
	return report.healthy ? 0 : 1;
}

function init(args: string[], io: CliIo): number {
	const valued = new Set(["--name", "--perfil", "--disciplinas", "--modulo", "--lenguaje"]);
	const modules: string[] = [];
	const values: Record<string, string> = {};
	let dir: string | undefined;
	for (let i = 0; i < args.length; i += 1) {
		const arg = args[i] as string;
		if (valued.has(arg)) {
			const value = args[i + 1];
			if (value === undefined) throw new UserError("init.missing_value", { option: arg });
			if (arg === "--modulo") modules.push(value);
			else values[arg] = value;
			i += 1;
		} else if (arg === "--no-memory") values[arg] = "";
		else if (arg.startsWith("-")) throw new UserError("init.unknown_option", { option: arg });
		else if (dir === undefined) dir = arg;
		else throw new UserError("init.unknown_option", { option: arg });
	}
	const extra = io.env["EVOL_DRIVEN_CONTROLLER_DIR"] ? { controllerDir: resolve(io.env["EVOL_DRIVEN_CONTROLLER_DIR"]) } : {};
	const result = initProject({
		dir: resolve(io.cwd, dir ?? "."),
		...(values["--name"] === undefined ? {} : { name: values["--name"] }),
		...(values["--perfil"] === undefined ? {} : { profile: values["--perfil"] }),
		...(values["--disciplinas"] === undefined ? {} : { disciplines: values["--disciplinas"].split(",").map((id) => id.trim()).filter((id) => id !== "") }),
		...(modules.length === 0 ? {} : { modules }),
		...(values["--lenguaje"] === undefined ? {} : { stack: values["--lenguaje"] }),
		...("--no-memory" in values ? { memory: false } : {}),
		...extra,
	});
	io.out(t("init.done", { name: result.name, root: result.root }));
	io.out(t("init.created"));
	io.out(t("init.engram", { project: result.engramProject }));
	for (const note of result.notes) io.out(`  · ${note}`);
	io.out(t("init.next"));
	return 0;
}

/** Read-only view of the memory mirror. Searching memory happens inside the agent session, never from this CLI. */
function memoria(io: CliIo): number {
	const root = findProjectRoot(io.cwd);
	if (!root) throw new UserError("cli.no_project", { cwd: io.cwd });
	const status = memoryStatus(root);
	io.out(t("memory.status", { total: status.total, pending: status.byState.pendiente, unverified: status.byState["enviado-no-verificado"], confirmed: status.byState.confirmado, failed: status.byState["error-recuperable"] + status.byState["error-bloqueante"] }));
	if (status.unreadable > 0) io.out(t("memory.unreadable", { count: status.unreadable }));
	io.out(t("memory.search_in_session"));
	return 0;
}

/** Runs one subcommand and returns the exit code. Errors meant for people are printed translated; others propagate. */
/** The help of the evol commands, in the language of the session. It is printed after the launcher's own help. */
export function evolHelpLines(): string[] {
	return [
		t("cli.help.title"),
		`  ${t("cli.help.human")}`,
		...["approve", "next", "interrogate", "disciplines", "backup_key", "restore_key"].map((key) => `    evol-driven ${t(`cli.help.${key}`)}`),
		`  ${t("cli.help.read")}`,
		...["init", "status", "doctor", "memoria", "agents", "library"].map((key) => `    evol-driven ${t(`cli.help.${key}`)}`),
	];
}

export async function runEvolCommand(argv: string[], io: CliIo = terminalIo()): Promise<number> {
	// D12: everything but approve/next may also be written under `evol` (`evol-driven evol skills list`).
	const [command, ...args] = argv[0] === "evol" ? argv.slice(1) : argv;
	try {
		switch (command) {
			case "approve": return await approve(args, io);
			case "next": return await next(io);
			case "interrogate": return await interrogate(args, io);
			case "disciplines": return await disciplines(args, io);
			case "backup-key": return await backupKey(args, io);
			case "restore-key": return await restoreKey(args, io);
			case "agents": return await agents(args, io);
			case "status": {
				for (const line of renderStatus(statusReport(context(io)))) io.out(line);
				return 0;
			}
			case "help":
			case "--help":
			case "-h":
			case undefined: {
				for (const line of evolHelpLines()) io.out(line);
				return 0;
			}
			case "init": return init(args, io);
			case "doctor": return await doctor(args, io);
			case "memoria": return memoria(io);
			default: {
				const handled = await runLibraryCommand(command, args, io);
				if (handled !== undefined) return handled;
				io.err(t("cli.unknown_command", { command: command ?? "" }));
				return 2;
			}
		}
	} catch (error) {
		if (error instanceof UserError) {
			io.err(error.message);
			return error instanceof NotInteractiveError ? 3 : 1;
		}
		throw error;
	}
}
