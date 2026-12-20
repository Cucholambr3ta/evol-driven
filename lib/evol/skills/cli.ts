// `evol-driven skills …`: the library, its audit and its approvals. Approving, revoking and incorporating are human
// acts: they need a real terminal and the person typing the skill's name (D22, D27); there is no `--yes`. Everything
// else is a read or an audit, which never grants trust by itself.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { resolveLocale } from "../../i18n/index.ts";
import type { CliIo } from "../cli.ts";
import { loadDisciplines } from "../disciplines.ts";
import { NotInteractiveError, UserError } from "../errors.ts";
import { t } from "../i18n.ts";
import { findProjectRoot } from "../paths.ts";
import { exportSkill } from "./archive.ts";
import { approveSkill, revokeSkill } from "./approve.ts";
import type { ApproveConfirm } from "./approve.ts";
import { auditSkill, parseDeclaration } from "./audit.ts";
import { checkSkill } from "./check.ts";
import type { Level } from "./check.ts";
import { defaultSkillsPaths, snapshotBase } from "./dirs.ts";
import type { SkillsPaths } from "./dirs.ts";
import { disciplineSkills, findSkill, listSkills, resolveSkillsDir } from "./library.ts";
import { requireReaders } from "./reader/config.ts";
import type { Reader } from "./reader/config.ts";
import { secondPass } from "./reader/pass2.ts";
import { selfTest } from "./reader/selftest.ts";
import { installedSkills, installSkill, uninstallSkill } from "./install.ts";
import { auditCatalog, provisionFactorySkills, syncCatalog } from "./catalog.ts";
import { skillRegistry, skillState } from "./registry.ts";
import { findingText, toolText, verdictLabel } from "./report.ts";
import type { AuditReport } from "./report.ts";
import { verifySnapshot } from "./snapshot.ts";
import { pendingApprovals, readApprovals, readManifest } from "./store.ts";

export const USAGE = "skills <list|check|export|audit|approve|revoke|incorporar|install|uninstall|registry|catalog> [name|origin] [--dir <folder>] [--json] [--disciplinas] [--pendientes] [--salida <file.zip>] [--propia] [--capacidades <file.json>] [--subproceso] [--autoprueba] [--lector <id>] [--global] [--reemplazar] [--estado] [--motivo <text>]";

const MARK: Record<Level, string> = { ok: "✓", aviso: "!", error: "×" };

function requireInteractive(io: CliIo): void {
	if (!io.interactive) throw new NotInteractiveError();
}

/** Typing the exact words is the act: anything else, including an empty answer, cancels. */
function typed(io: CliIo): ApproveConfirm & { confirmReplace(name: string): Promise<void> } {
	const expect = async (prompt: string, expected: string, cancel: string): Promise<void> => {
		const answer = (await io.ask(prompt)).trim();
		if (answer !== expected) throw new UserError(cancel);
	};
	return {
		approver: io.user,
		name: (skill) => expect(t("skills.approve.type_name", { skill }), skill, "skills.approve.cancelled_name"),
		warnings: () => expect(t("skills.approve.type_accept"), t("skills.approve.accept_phrase"), "skills.approve.cancelled_warnings"),
		confirmReplace: (name) => expect(t("skills.incorporate.type_replace", { name, word: t("skills.incorporate.replace_word") }), `${t("skills.incorporate.replace_word")} ${name}`, "skills.incorporate.cancelled_replace"),
	};
}

function list(io: CliIo, paths: SkillsPaths, dir: string, v: { json?: boolean; disciplinas?: boolean; pendientes?: boolean }): number {
	const manifest = readManifest(dir);
	const approvals = readApprovals(paths);
	const skills = listSkills(dir);
	const states = skills.map((s) => ({ id: s.id, estado: skillState(s, approvals.get(s.id)) }));
	if (v.pendientes === true) {
		const waiting = pendingApprovals(states);
		if (v.json === true) io.out(JSON.stringify({ carpeta: dir, pendientes: waiting }, null, 2));
		else if (waiting.length === 0) io.out(t("skills.list.all_approved", { dir }));
		else {
			io.out(t("skills.list.pending_header", { dir, count: waiting.length }));
			for (const w of waiting) io.out(`  ${w.id}  (${t(`skills.pending.${w.motivo.replaceAll("-", "_")}`)})`);
			io.out(t("skills.list.pending_hint"));
		}
		return 0;
	}
	const disciplines = disciplineSkills(loadDisciplines(), dir);
	const covered = disciplines.filter((d) => d.disponible).length;
	if (v.json === true) {
		io.out(JSON.stringify({ carpeta: dir, skills: skillRegistry(paths, dir), disciplinas: disciplines }, null, 2));
		return 0;
	}
	if (v.disciplinas === true) {
		for (const d of disciplines) io.out(`${d.id}  ${d.tipo}  ${d.skill ?? "—"}  ${d.skill === null ? t("skills.list.no_skill_declared") : d.disponible ? "✓" : t("skills.list.no_skill")}`);
		io.out(t("skills.list.disciplines_covered", { covered, total: disciplines.length }));
		return 0;
	}
	io.out(t("skills.list.header", { dir, count: skills.length }));
	if (skills.length === 0) io.out(t("skills.list.empty"));
	for (const s of skills) {
		const entry = manifest.skills[s.id];
		const phases = entry && entry.fases.length > 0 ? entry.fases.join(",") : t("skills.list.no_phase");
		const state = states.find((x) => x.id === s.id)?.estado ?? "sin-auditar";
		io.out(`${s.id}  ${t(`skills.state.${String(state).replaceAll("-", "_")}`)}  [${phases}]  — ${s.descripcion.length > 70 ? `${s.descripcion.slice(0, 69)}…` : s.descripcion}`);
		if (s.error) io.out(`  ⚠ ${t("skills.list.broken", { reason: s.error })}`);
	}
	io.out(t("skills.list.disciplines_covered", { covered, total: disciplines.length }));
	return 0;
}

function check(io: CliIo, dir: string, name: string | undefined, json: boolean): number {
	const manifest = readManifest(dir);
	const skills = name ? [findSkill(dir, name)] : listSkills(dir);
	const results = skills.map((s) => checkSkill(s, manifest.skills[s.id]));
	if (json) io.out(JSON.stringify(results, null, 2));
	else {
		if (results.length === 0) io.out(t("skills.check.none", { dir }));
		for (const r of results) {
			io.out(`${MARK[r.nivel]} ${r.skill}`);
			const problems = r.hallazgos.filter((h) => h.nivel !== "ok");
			for (const h of problems) io.out(`    ${MARK[h.nivel]} ${t(h.codigo, h.params)}${h.archivo ? ` (${h.archivo})` : ""}`);
			if (problems.length === 0) io.out(`    ${t("skills.check.no_problems")}`);
		}
		const errors = results.filter((r) => r.nivel === "error").length;
		const warnings = results.filter((r) => r.nivel === "aviso").length;
		if (results.length > 0) io.out(t("skills.check.summary", { count: results.length, errors, warnings }));
	}
	return results.some((r) => r.nivel === "error") ? 1 : 0;
}

function exportOne(io: CliIo, dir: string, name: string | undefined, target: string | undefined): number {
	if (!name) throw new UserError("cli.usage", { usage: "skills export <name> [--salida <file.zip>]" });
	const skill = findSkill(dir, name);
	const file = resolve(io.cwd, target ?? `${skill.id}.zip`);
	if (existsSync(file)) throw new UserError("skills.export.exists", { file });
	const { zip, huella, archivos } = exportSkill(skill);
	writeFileSync(file, zip);
	io.out(t("skills.export.done", { skill: skill.id, count: archivos, huella }));
	io.out(`→ ${file}`);
	return 0;
}

function chooseReaders(paths: SkillsPaths, id: string | undefined): Reader[] {
	const readers = requireReaders(paths);
	if (id === undefined) return readers;
	const one = readers.find((r) => r.id === id);
	if (!one) throw new UserError("skills.reader.unknown", { id, known: readers.map((r) => r.id).join(", ") });
	return [one];
}

async function auditReport(io: CliIo, paths: SkillsPaths, origin: string | undefined, v: { propia?: boolean; capacidades?: string; json?: boolean; subproceso?: boolean; lector?: string }): Promise<{ code: number; report: AuditReport }> {
	if (!origin) throw new UserError("skills.audit.what");
	const capacidades = v.capacidades ? parseDeclaration(readFileSync(resolve(io.cwd, v.capacidades), "utf8"), v.capacidades) : undefined;
	const isRemote = /^[a-z][a-z0-9+.-]*:\/\//i.test(origin) || /^git@/.test(origin);
	const first = auditSkill(isRemote ? origin : resolve(io.cwd, origin), { paths, propia: v.propia === true, ...(capacidades ? { capacidades } : {}) });
	let report = first.report;
	// the readers are asked before the verdict is shown, so what is shown is the whole audit
	if (v.subproceso === true && report.huella) report = await secondPass(paths, report.huella, chooseReaders(paths, v.lector));
	if (v.json === true) io.out(JSON.stringify({ ...report, informe: first.informe, cuarentena: first.cuarentena }, null, 2));
	else {
		io.out(t(report.origen.propia ? "skills.audit.header_own" : "skills.audit.header_third", { skill: report.skill, origin: report.origen.tipo }));
		if (report.huella) io.out(t("skills.audit.fingerprint", { huella: report.huella }));
		io.out(t("skills.audit.verdict", { verdict: verdictLabel(report.veredicto) }));
		for (const h of report.hallazgos) io.out(`  ${h.nivel === "bloqueo" ? "×" : "!"} ${findingText(h)}${h.archivo ? ` (${h.archivo})` : ""}`);
		const tools = Object.entries(report.herramientas).map(([n, r]) => `${n} ${r.estado === "ok" ? "✓" : r.estado === "no-aplica" ? "–" : "✗"}${r.codigo && r.estado !== "ok" ? ` (${toolText(r)})` : ""}`);
		if (tools.length > 0) io.out(t("skills.audit.tools", { tools: tools.join(" · ") }));
		if (report.capacidades.propuesta) {
			io.out(t("skills.audit.proposed"));
			io.out(JSON.stringify({ version: 1, scripts: report.capacidades.propuesta }, null, 2));
		}
		if (first.informe) io.out(t("skills.audit.report", { file: first.informe }));
		if (first.cuarentena) io.out(t("skills.audit.quarantine", { dir: first.cuarentena }));
		io.out(
			report.pasadas.subproceso === "hecha"
				? t("skills.audit.pass2_done", { readers: (report.subproceso?.lectores ?? []).map((l) => l.id).join(", ") })
				: report.pasadas.subproceso === "fallo"
					? t("skills.audit.pass2_failed", { detail: report.subproceso?.detalle ?? "" })
					: t("skills.audit.pass2_pending"),
		);
		if (report.veredicto === "no-auditada") io.out(t("skills.audit.not_audited_hint"));
	}
	return { code: report.veredicto === "pass" || report.veredicto === "warn" ? 0 : 1, report };
}

async function selfTestCommand(io: CliIo, paths: SkillsPaths, json: boolean, readerId?: string): Promise<number> {
	const results: Record<string, { fiable: boolean; detalle: string }> = {};
	for (const reader of chooseReaders(paths, readerId)) {
		const r = await selfTest(paths, reader);
		results[reader.id] = { fiable: r.fiable, detalle: t(r.codigo, r.params) };
	}
	if (json) io.out(JSON.stringify(results, null, 2));
	else for (const [id, r] of Object.entries(results)) io.out(`${r.fiable ? "✓" : "×"} ${id}: ${t(r.fiable ? "skills.reader.trusted" : "skills.reader.not_trusted")}: ${r.detalle}`);
	return Object.values(results).every((r) => r.fiable) ? 0 : 1;
}

async function approve(io: CliIo, paths: SkillsPaths, dir: string, name: string | undefined): Promise<number> {
	// fail before reading anything when nobody is there to approve
	requireInteractive(io);
	if (!name) throw new UserError("cli.usage", { usage: "skills approve <name> [--dir <folder>]" });
	const result = await approveSkill({ paths, dir }, name, typed(io), (line) => io.out(line));
	io.out(t(result.estado === "aprobada" ? "skills.approve.done" : "skills.approve.done_warnings", { skill: name, huella: `${result.huella.slice(0, 16)}…` }));
	return 0;
}

async function revoke(io: CliIo, paths: SkillsPaths, dir: string, name: string | undefined, motivo: string | undefined): Promise<number> {
	requireInteractive(io);
	if (!name) throw new UserError("cli.usage", { usage: "skills revoke <name> --motivo <text>" });
	await revokeSkill({ paths, dir }, name, motivo ?? "", typed(io));
	io.out(t("skills.revoke.done", { skill: name }));
	return 0;
}

/**
 * Audit, copy and approve in one go, for a person at a terminal. What is copied is the audited snapshot (never the
 * folder the origin points to, which can change), and nothing is replaced without typing so.
 */
async function incorporar(io: CliIo, paths: SkillsPaths, dir: string, origin: string | undefined, v: { propia?: boolean; capacidades?: string; lector?: string }): Promise<number> {
	requireInteractive(io);
	const { code, report } = await auditReport(io, paths, origin, { ...v, subproceso: true });
	if (code !== 0 || !report.huella) {
		io.out(t("skills.incorporate.refused"));
		return 1;
	}
	const name = report.skill;
	if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new UserError("skills.incorporate.bad_name", { name });
	const confirm = typed(io);
	const target = join(dir, name);
	const alreadyThere = origin !== undefined && resolve(io.cwd, origin) === target;
	if (!alreadyThere) {
		const source = join(snapshotBase(paths, report.huella), "skill");
		if (!verifySnapshot(source, report.huella)) throw new UserError("skills.audit.snapshot_changed");
		if (existsSync(target) && findSkill(dir, name).huella !== report.huella) {
			io.out(t("skills.incorporate.different_exists", { name, dir }));
			await confirm.confirmReplace(name);
			renameSync(target, join(dir, `.${name}.previous-${Date.now()}`));
		}
		if (!existsSync(target)) {
			mkdirSync(dirname(target), { recursive: true });
			cpSync(source, target, { recursive: true });
		}
	}
	const result = await approveSkill({ paths, dir }, name, confirm, (line) => io.out(line));
	io.out(t("skills.incorporate.done", { skill: name, huella: `${result.huella.slice(0, 16)}…` }));
	io.out(t("skills.incorporate.next", { skill: name }));
	return 0;
}

function install(io: CliIo, paths: SkillsPaths, name: string | undefined, v: { global?: boolean; reemplazar?: boolean; estado?: boolean; json?: boolean }): number {
	const scope = v.global === true ? "global" : "proyecto";
	const root = findProjectRoot(io.cwd);
	const locale = resolveLocale(io.env);
	if (v.estado === true) {
		const rows = installedSkills(paths, scope, root, locale, io.env);
		if (v.json === true) io.out(JSON.stringify(rows, null, 2));
		else if (rows.length === 0) io.out(t("skills.install.none"));
		else for (const r of rows) io.out(`${r.estado === "vigente" ? "✓" : "×"} ${r.skill} (${r.carpeta}): ${t(`skills.install.state.${r.estado}`)}`);
		return rows.some((r) => r.estado !== "vigente") ? 1 : 0;
	}
	if (!name) throw new UserError("cli.usage", { usage: "skills install <name> [--global] [--reemplazar]" });
	const outcome = installSkill({ paths, name, locale, scope, projectRoot: root, replace: v.reemplazar === true, env: io.env });
	if (v.json === true) io.out(JSON.stringify(outcome, null, 2));
	else io.out(`${outcome.resultado === "instalada" || outcome.resultado === "reemplazada" ? "+" : outcome.resultado === "sin-cambios" ? "=" : "!"} ${outcome.skill}: ${t(`skills.install.result.${outcome.resultado.replaceAll("-", "_")}`)}${outcome.carpeta ? ` (${outcome.carpeta})` : ""}${outcome.codigo ? ` — ${t(outcome.codigo, outcome.params)}` : ""}`);
	return outcome.resultado === "existe" || outcome.resultado === "rechazada" || outcome.resultado === "no-aplica" ? 1 : 0;
}

function uninstall(io: CliIo, paths: SkillsPaths, name: string | undefined, v: { global?: boolean; json?: boolean }): number {
	if (!name) throw new UserError("cli.usage", { usage: "skills uninstall <name> [--global]" });
	const outcome = uninstallSkill({ paths, name, scope: v.global === true ? "global" : "proyecto", projectRoot: findProjectRoot(io.cwd), env: io.env });
	if (v.json === true) io.out(JSON.stringify(outcome, null, 2));
	else io.out(`${outcome.resultado === "quitada" ? "-" : "="} ${name}: ${t(`skills.uninstall.result.${outcome.resultado.replaceAll("-", "_")}`)}${outcome.carpeta ? ` (${outcome.carpeta})` : ""}`);
	return outcome.resultado === "ajena" ? 1 : 0;
}

function catalog(io: CliIo, paths: SkillsPaths, sub: string | undefined, v: { json?: boolean; reemplazar?: boolean }): number {
	if (sub === "sync") {
		const rows = syncCatalog({ paths, replace: v.reemplazar === true });
		const count = (r: string) => rows.filter((x) => x.resultado === r).length;
		if (v.json === true) io.out(JSON.stringify(rows, null, 2));
		else {
			for (const row of rows.filter((x) => x.resultado !== "sin-cambios")) io.out(t("skills.catalog.row", { id: row.id, result: t(`skills.catalog.result.${row.resultado.replaceAll("-", "_")}`) }));
			io.out(t("skills.catalog.sync_summary", { dir: paths.library, copied: count("copiada"), same: count("sin-cambios"), different: count("diferente"), replaced: count("reemplazada") }));
		}
		return count("diferente") > 0 ? 1 : 0;
	}
	if (sub === "provision") {
		const result = provisionFactorySkills({ paths, locale: resolveLocale(io.env), env: io.env });
		if (v.json === true) io.out(JSON.stringify(result, null, 2));
		else {
			io.out(t("skills.catalog.provisioned", { count: result.disponibles.length }));
			for (const o of result.omitidas) io.out(t("skills.catalog.provision_skipped", { id: o.id, reason: o.motivo }));
		}
		return 0;
	}
	if (sub === "audit") {
		const { filas, ausentes } = auditCatalog({ paths });
		if (v.json === true) io.out(JSON.stringify({ filas, ausentes }, null, 2));
		else {
			for (const f of filas) io.out(t("skills.catalog.audit_row", { id: f.id, verdict: verdictLabel(f.veredicto), blocks: f.bloqueos, warns: f.avisos, tools: f.herramientasFaltan.length ? t("skills.catalog.audit_tools", { tools: f.herramientasFaltan.join(", ") }) : "" }));
			if (ausentes.length > 0) io.out(t("skills.catalog.audit_missing", { ids: ausentes.join(", ") }));
			const n = (x: string) => filas.filter((f) => f.veredicto === x).length;
			io.out(t("skills.catalog.audit_summary", { total: filas.length, pass: n("pass"), warn: n("warn"), block: n("block"), noaudit: n("no-auditada") }));
		}
		return ausentes.length > 0 || filas.some((f) => f.veredicto === "block" || f.veredicto === "no-auditada") ? 1 : 0;
	}
	throw new UserError("skills.catalog.usage");
}

export async function runSkillsCommand(argv: string[], io: CliIo): Promise<number> {
	let parsed;
	try {
		parsed = parseArgs({
			args: argv,
			allowPositionals: true,
			options: {
				dir: { type: "string" }, json: { type: "boolean" }, disciplinas: { type: "boolean" }, salida: { type: "string" }, propia: { type: "boolean" },
				capacidades: { type: "string" }, subproceso: { type: "boolean" }, autoprueba: { type: "boolean" }, lector: { type: "string" }, global: { type: "boolean" },
				reemplazar: { type: "boolean" }, estado: { type: "boolean" }, pendientes: { type: "boolean" }, motivo: { type: "string" },
			},
		});
	} catch (e) {
		throw new UserError("cli.bad_arguments", { detail: (e as Error).message });
	}
	const { values: v, positionals } = parsed;
	const [action, name] = positionals;
	const paths = defaultSkillsPaths(io.env);
	const dir = resolveSkillsDir(paths.library, v.dir ? resolve(io.cwd, v.dir) : undefined);
	switch (action) {
		case "list": return list(io, paths, dir, v);
		case "check": return check(io, dir, name, v.json === true);
		case "export": return exportOne(io, dir, name, v.salida);
		case "audit": return v.autoprueba === true ? selfTestCommand(io, paths, v.json === true, v.lector) : (await auditReport(io, paths, name, v)).code;
		case "approve": return approve(io, paths, dir, name);
		case "revoke": return revoke(io, paths, dir, name, v.motivo);
		case "incorporar": return incorporar(io, paths, dir, name, v);
		case "install": return install(io, paths, name, v);
		case "uninstall": return uninstall(io, paths, name, v);
		case "catalog": return catalog(io, paths, name, v);
		case "registry": {
			const rows = skillRegistry(paths, dir);
			if (v.json === true) io.out(JSON.stringify(rows, null, 2));
			else for (const r of rows) io.out(`${r.id}  ${r.version ?? "-"}  ${r.licencia ?? "-"}  ${r.idiomas.join("+") || "-"}  ${r.huella.slice(0, 12)}  ${t(`skills.state.${r.estado.replaceAll("-", "_")}`)}`);
			return 0;
		}
		default:
			throw new UserError("cli.usage", { usage: USAGE });
	}
}
