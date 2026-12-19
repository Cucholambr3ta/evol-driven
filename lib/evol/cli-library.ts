// Commands of the skills, improvements and sprints stage (E4d), dispatched from `runEvolCommand` so the single
// executable keeps one entry point. `evol-driven evol <command>` is accepted as well as `evol-driven <command>` (D12).
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import type { CliIo } from "./cli.ts";
import { loadConfig } from "./config.ts";
import { loadDisciplines } from "./disciplines.ts";
import { UserError } from "./errors.ts";
import { t } from "./i18n.ts";
import { addImprovement, closeImprovement, inboxFile, readInbox } from "./improve.ts";
import { findProjectRoot, packageVersion } from "./paths.ts";
import { runSkillsCommand } from "./skills/cli.ts";
import { analizarSprints, CARPETA_SPRINTS } from "./sprints.ts";

/** Names of the commands this stage adds; the executable uses them to route to the library without opening the agent. */
export const LIBRARY_COMMANDS = ["skills", "mejora", "sprint"] as const;

function mejora(argv: string[], io: CliIo): number {
	let parsed;
	try {
		parsed = parseArgs({ args: argv, allowPositionals: true, options: { evidencia: { type: "string" }, nota: { type: "string" }, todas: { type: "boolean" }, json: { type: "boolean" } } });
	} catch (e) {
		throw new UserError("cli.bad_arguments", { detail: (e as Error).message });
	}
	const { values, positionals } = parsed;
	const [action, ...rest] = positionals;
	const file = inboxFile(io.env);
	switch (action) {
		case "add": {
			const root = findProjectRoot(io.cwd);
			const entry = addImprovement({ texto: rest.join(" "), proyecto: root ? basename(root) : null, version: packageVersion(), ...(values.evidencia ? { evidencia: values.evidencia } : {}) }, file);
			io.out(t("improve.added", { id: entry.id }));
			return 0;
		}
		case "list": {
			const all = readInbox(file);
			const shown = values.todas === true ? all : all.filter((e) => e.estado === "pendiente");
			if (values.json === true) io.out(JSON.stringify(shown, null, 2));
			else if (shown.length === 0) io.out(t("improve.none", { which: t(values.todas === true ? "improve.which_all" : "improve.which_pending"), file }));
			else for (const e of shown) io.out(`${e.id} [${e.estado}] ${e.fecha.slice(0, 10)} ${e.proyecto ?? "-"} (${e.version}): ${e.texto}${e.nota ? ` — ${e.nota}` : ""}`);
			return 0;
		}
		case "hecha":
		case "descartar": {
			const id = rest[0];
			if (!id) throw new UserError("cli.usage", { usage: t("improve.usage") });
			const closed = closeImprovement(id, action === "hecha" ? "hecha" : "descartada", values.nota, file);
			io.out(t("improve.closed", { id: closed.id, state: closed.estado }));
			return 0;
		}
		default:
			throw new UserError("cli.usage", { usage: t("improve.usage") });
	}
}

function sprint(argv: string[], io: CliIo): number {
	let parsed;
	try {
		parsed = parseArgs({ args: argv, allowPositionals: true, options: { json: { type: "boolean" } } });
	} catch (e) {
		throw new UserError("cli.bad_arguments", { detail: (e as Error).message });
	}
	const accion = parsed.positionals[0];
	if (accion !== "check" && accion !== "estado") throw new UserError("cli.usage", { usage: t("sprints.usage") });
	const root = findProjectRoot(io.cwd);
	if (!root) throw new UserError("cli.no_project", { cwd: io.cwd });
	const config = loadConfig(root, loadDisciplines());
	const varios = config.modules.length > 1;
	const analisis = config.modules
		.map((m) => ({ nombre: m.name, raiz: join(root, m.root) }))
		.filter((m) => existsSync(join(m.raiz, CARPETA_SPRINTS)))
		.map((m) => ({ ...m, ...analizarSprints(m.raiz) }));
	const bloqueos = analisis.reduce((n, a) => n + a.hallazgos.length, 0);
	const text = (h: { codigo: string; params?: Record<string, string | number> }): string => t(h.codigo, h.params);
	if (parsed.values.json === true) {
		io.out(JSON.stringify({ sprints: analisis.flatMap((a) => a.estados.map((e) => ({ modulo: a.nombre, ...e }))), hallazgos: analisis.flatMap((a) => a.hallazgos.map((h) => ({ modulo: a.nombre, archivo: h.archivo, nivel: h.nivel, codigo: h.codigo, params: h.params ?? {}, mensaje: text(h) }))) }, null, 2));
		return accion === "check" && bloqueos > 0 ? 1 : 0;
	}
	if (analisis.length === 0) {
		io.out(t("sprints.nothing"));
		return 0;
	}
	for (const a of analisis) {
		const prefix = varios ? `[${a.nombre}] ` : "";
		if (accion === "estado") for (const e of a.estados) io.out(t("sprints.row", { prefix, id: e.id, title: e.titulo, done: e.hechas, total: e.total, closed: e.cerrado ? t("sprints.closed_mark") : "" }));
		if (accion === "check" || a.hallazgos.length > 0) for (const h of a.hallazgos) io.out(`  × ${prefix}${h.archivo}: ${text(h)}`);
	}
	if (accion === "check") io.out(bloqueos === 0 ? t("sprints.ok") : t("sprints.blocks", { count: bloqueos }));
	return accion === "check" && bloqueos > 0 ? 1 : 0;
}

/** Runs one command of this stage; undefined when `command` is not one of them. */
export async function runLibraryCommand(command: string | undefined, args: string[], io: CliIo): Promise<number | undefined> {
	switch (command) {
		case "skills": return runSkillsCommand(args, io);
		case "mejora": return mejora(args, io);
		case "sprint": return sprint(args, io);
		default: return undefined;
	}
}
