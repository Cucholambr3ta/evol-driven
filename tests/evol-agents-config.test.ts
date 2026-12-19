import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installAgents } from "../lib/evol/agents/install.ts";
import { approvedSwitchOffs, changeAgentSwitch, projectAgents } from "../lib/evol/agents/switch.ts";
import { runEvolCommand } from "../lib/evol/cli.ts";
import type { CliIo } from "../lib/evol/cli.ts";
import { loadConfig } from "../lib/evol/config.ts";
import { loadDisciplines } from "../lib/evol/disciplines.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { loadContext } from "../lib/evol/pipeline.ts";
import { initState } from "../lib/evol/state.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));
const registry = loadDisciplines();
const verifier = registry.all().find((d) => d.rol === "verificador")!;
const builder = registry.all().find((d) => d.rol === "constructor")!;

function project(t: test.TestContext, agentes?: Record<string, unknown>) {
	const root = mkdtempSync(join(tmpdir(), "evol-agcfg-"));
	const controller = join(root, "..", `ctl-${Date.now()}-${Math.random().toString(16).slice(2)}`);
	t.after(() => { rmSync(root, { recursive: true, force: true }); rmSync(controller, { recursive: true, force: true }); });
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, locale: "en", modules: [{ name: "app", disciplinas: ["BDD"] }], ...(agentes ? { agentes } : {}) }));
	initState(root);
	return { root, controller };
}
const ctxOf = (p: { root: string; controller: string }) => loadContext(p.root, { controllerDir: p.controller });
function io(p: { root: string; controller: string }, answers: string[] = [], interactive = true) {
	const out: string[] = [];
	const value: CliIo = { interactive, cwd: p.root, user: "persona", env: { EVOL_DRIVEN_CONTROLLER_DIR: p.controller, LC_ALL: "en_US.UTF-8" }, ask: async () => answers.shift() ?? "", out: (l) => out.push(l), err: (l) => out.push(l) };
	return { value, out };
}

test("the config accepts a valid agentes section and rejects every escalation when it loads", (t) => {
	const ok = project(t, { [builder.id]: { modelo: "anthropic/claude-sonnet-5-5", presupuesto: { turnos: 5 } } });
	assert.equal(loadConfig(ok.root, registry).agentes?.[builder.id]?.presupuesto?.turnos, 5);
	for (const bad of [
		{ [verifier.id]: { permiso: "escritura" } },
		{ [verifier.id]: { herramientas: ["bash"] } },
		{ [builder.id]: { presupuesto: { tokens: 99_999_999 } } },
		{ NoExiste: {} },
		{ [builder.id]: { extra: 1 } },
	]) {
		const p = project(t, bad);
		assert.throws(() => loadConfig(p.root, registry), undefined, JSON.stringify(bad));
	}
	const legacy = project(t, { ODD_API: { activo: true } });
	assert.doesNotThrow(() => loadConfig(legacy.root, registry), "legacy discipline ids keep working (D15)");
});

test("a mandatory agent switched off by editing the config is refused where agents are used; doctor says so", async (t) => {
	const p = project(t, { [verifier.id]: { activo: false } });
	assert.doesNotThrow(() => loadConfig(p.root, registry), "the shape is valid; the missing human act is what is wrong");
	const ctx = ctxOf(p);
	assert.throws(() => projectAgents(ctx), /mandatory/);
	assert.throws(() => installAgents(ctx, { LC_ALL: "en_US.UTF-8" }), /mandatory/);
	assert.equal(existsSync(join(p.root, ".pi", "agents")), false, "nothing was written");
	const r = io(p);
	assert.equal(await runEvolCommand(["doctor"], r.value), 1);
	assert.match(r.out.join("\n"), /Agents: .*mandatory/);
});

test("switching a mandatory agent off is a signed act of a person; on again removes it; no terminal, no change", async (t) => {
	const p = project(t);
	const refused = io(p, [], false);
	assert.equal(await runEvolCommand(["agents", "disable", verifier.id], refused.value), 3);
	assert.equal(loadConfig(p.root, registry).agentes?.[verifier.id], undefined);
	const wrong = io(p, ["otra"]);
	assert.equal(await runEvolCommand(["agents", "disable", verifier.id], wrong.value), 1);
	assert.equal(loadConfig(p.root, registry).agentes?.[verifier.id], undefined, "a wrong confirmation changes nothing");
	const right = io(p, [verifier.id]);
	assert.equal(await runEvolCommand(["agents", "disable", verifier.id], right.value), 0, right.out.join("\n"));
	const ctx = ctxOf(p);
	assert.deepEqual(approvedSwitchOffs(ctx), [verifier.id]);
	assert.equal(projectAgents(ctx).find((a) => a.discipline === verifier.id)!.activo, false);
	assert.match(readFileSync(join(p.root, ".evol", "gate-log.jsonl"), "utf8"), /agente-apagado:/);
	const on = io(p, [verifier.id]);
	assert.equal(await runEvolCommand(["agents", "enable", verifier.id], on.value), 0);
	assert.deepEqual(approvedSwitchOffs(ctxOf(p)), []);
	await assert.rejects(() => changeAgentSwitch(ctxOf(p), verifier.id, true, async () => ({ approver: "x" })), /already on/);
});

test("a switch-off recorded in a tampered gate log is not believed", async (t) => {
	const p = project(t);
	assert.equal(await runEvolCommand(["agents", "disable", verifier.id], io(p, [verifier.id]).value), 0);
	const log = join(p.root, ".evol", "gate-log.jsonl");
	writeFileSync(log, readFileSync(log, "utf8").replace("agente-apagado", "agente-xpagado"));
	assert.deepEqual(approvedSwitchOffs(ctxOf(p)), [], "a log that does not verify approves nothing");
	assert.throws(() => projectAgents(ctxOf(p)), /mandatory/);
});

test("install writes the active agents into .pi/agents, is idempotent, skips the ones off and leaves foreign agents alone", async (t) => {
	const p = project(t, { [builder.id]: { activo: false, instrucciones: "usa pnpm" } });
	mkdirSync(join(p.root, ".pi", "agents"), { recursive: true });
	writeFileSync(join(p.root, ".pi", "agents", "mio.md"), "---\nname: mio\ndescription: x\ntools:\n  - read\n---\nhola\n");
	writeFileSync(join(p.root, ".pi", "agents", "evol-viejo.md"), "stale");
	const first = installAgents(ctxOf(p), { LC_ALL: "en_US.UTF-8" });
	assert.equal(first.written.length, 34, "35 minus the one switched off");
	assert.deepEqual(first.removed, ["evol-viejo.md"]);
	assert.ok(!readdirSync(first.dir).includes(`evol-${builder.id.toLowerCase()}.md`));
	assert.ok(readdirSync(first.dir).includes("mio.md"));
	const again = installAgents(ctxOf(p), { LC_ALL: "en_US.UTF-8" });
	assert.equal(again.written.length, 0);
	assert.equal(again.unchanged.length, 34);
	const text = readFileSync(join(first.dir, `evol-${verifier.id.toLowerCase()}.md`), "utf8");
	assert.match(text, /read-only/);
	const list = io(p);
	assert.equal(await runEvolCommand(["agents", "list"], list.value), 0);
	assert.equal(list.out.length, 35);
	assert.ok(list.out.some((l) => l.includes(builder.id) && l.includes("off")));
});

test("project instructions reach the generated file as data below the rules", (t) => {
	const p = project(t, { [builder.id]: { instrucciones: "responde en verso" } });
	installAgents(ctxOf(p), { LC_ALL: "en_US.UTF-8" });
	const text = readFileSync(join(p.root, ".pi", "agents", `evol-${builder.id.toLowerCase()}.md`), "utf8");
	assert.ok(text.indexOf("## Rules") < text.indexOf("responde en verso"));
});

test("a lost key with a log already written is not replaced by switching an agent: the act is refused", async (t) => {
	const p = project(t);
	assert.equal(await runEvolCommand(["agents", "disable", verifier.id], io(p, [verifier.id]).value), 0);
	rmSync(join(p.controller, "keys"), { recursive: true, force: true });
	const r = io(p, [builder.id]);
	assert.equal(await runEvolCommand(["agents", "disable", builder.id], r.value), 1);
	assert.match(r.out.join("\n"), /gate key of this project is missing/);
	assert.equal(loadConfig(p.root, registry).agentes?.[builder.id], undefined, "nothing changed");
});

test("verify BLOCKS a phase while a mandatory agent is off without a signed record, and passes the check once a person did it", async (t) => {
	const { verifyPhase } = await import("../lib/evol/pipeline.ts");
	const off = project(t, { [verifier.id]: { activo: false } });
	const findings = await verifyPhase(ctxOf(off), "briefing");
	assert.ok(findings.some((f) => f.disciplina === "AGENTES" && /mandatory/.test(f.mensaje) && f.nivel !== "aviso"), JSON.stringify(findings));
	const clean = project(t);
	assert.equal((await verifyPhase(ctxOf(clean), "briefing")).some((f) => f.disciplina === "AGENTES"), false);
	assert.equal(await runEvolCommand(["agents", "disable", verifier.id], io(clean, [verifier.id]).value), 0);
	assert.equal((await verifyPhase(ctxOf(clean), "briefing")).some((f) => f.disciplina === "AGENTES"), false, "a signed switch-off is accepted");
});
