import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { defaultProbes, runDoctor } from "../lib/evol/doctor.ts";
import type { DoctorProbes } from "../lib/evol/doctor.ts";
import { legacyKeyDir } from "../lib/evol/paths.ts";
import { resume } from "../lib/evol/continuity.ts";
import { approveWithController, verifyGate } from "../lib/evol/controller.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { journalRead } from "../lib/evol/journal.ts";
import { loadContext } from "../lib/evol/pipeline.ts";
import { statusReport } from "../lib/evol/status.ts";
import { readLegacyOdd } from "../lib/evol/memory/sync.ts";
import type { MemoryPort } from "../lib/evol/memory/sync.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

/**
 * E10/T4 (R13, D20): a complete evol 0.5 project is taken up without losing its history. The gate log comes from the
 * real evol 0.5.0 code (spike S8, four entries signed with a test key); the rest of `.evol/` has the 0.5 shapes.
 */
const FIXTURE = join(import.meta.dirname, "../docs/fusion/spikes/s8/fixture-v050");
const PROJECT_ID = "legacy-1";

interface Legacy {
	root: string;
	controller: string;
	configDir: string;
	home: string;
	env: NodeJS.ProcessEnv;
}

const CHECKPOINT = "# Checkpoint — demo\n\nGuardado el 2026-10-26T16:15:52.206Z · fase **retro**\n\n## Notas del agente\n\n- 2026-10-26T14:50:20.774Z: nota de 0.5\n";
const JOURNAL = [
	{ ts: "2026-10-25T09:22:16.126Z", type: "project-adopted", name: "demo", phase: "briefing", perfil: "base" },
	{ ts: "2026-10-25T10:06:04.549Z", type: "approved", phase: "briefing", approver: "persona", seq: 0, artifacts: 1 },
	{ ts: "2026-10-26T15:08:39.687Z", type: "checkpoint", fase: "build", sinCommit: 3, traspaso: false, nota: true },
]
	.map((e) => JSON.stringify(e))
	.join("\n");

function legacyProject(t: test.TestContext, extraConfig: Record<string, unknown> = {}): Legacy {
	const base = mkdtempSync(join(tmpdir(), "evol-v050-"));
	t.after(() => rmSync(base, { recursive: true, force: true }));
	const root = join(base, "project");
	const controller = join(base, "controller");
	const configDir = join(base, "config");
	const home = join(base, "home");
	for (const dir of [root, controller, home, join(root, ".evol"), join(configDir, "keys")]) mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(root, "evol.config.json"),
		JSON.stringify({
			name: "demo",
			version: 1,
			locale: "en",
			memory: { wing: "demo-wing" },
			modules: [{ name: "app", disciplinas: ["BDD", "ODD_API", "ODD_OBS"] }],
			...extraConfig,
		}),
	);
	writeFileSync(
		join(root, ".evol", "state.json"),
		JSON.stringify({
			version: 1,
			projectId: PROJECT_ID,
			currentPhase: "spec",
			completed: [{ phase: "briefing", at: "2026-10-25T10:06:04.549Z" }],
			creadoCon: { version: "0.3.2", canal: "estable", commit: "e3a2570" },
			ciclo: 3,
			ciclos: [{ ciclo: 1, cerradoEl: "2026-10-26T02:17:26.933Z" }, { ciclo: 2, cerradoEl: "2026-11-16T05:02:00.234Z" }],
		}, null, 2),
	);
	copyFileSync(join(FIXTURE, "gate-log.jsonl"), join(root, ".evol", "gate-log.jsonl"));
	writeFileSync(join(root, ".evol", "journal.jsonl"), `${JOURNAL}\n`);
	writeFileSync(join(root, ".evol", "checkpoint.md"), CHECKPOINT);
	copyFileSync(join(FIXTURE, "clave-de-prueba.hex"), join(configDir, "keys", `${PROJECT_ID}.key`));
	return { root, controller, configDir, home, env: { EVOL_DRIVEN_CONTROLLER_DIR: controller, EVOL_CONFIG_DIR: configDir, HOME: home, LANG: "en_US.UTF-8" } };
}

/** The 0.5 key location is read from the process environment; set it for the duration of one run. */
async function withLegacyEnv<T>(l: Legacy, run: () => Promise<T> | T): Promise<T> {
	const before = process.env["EVOL_CONFIG_DIR"];
	process.env["EVOL_CONFIG_DIR"] = l.configDir;
	try {
		return await run();
	} finally {
		if (before === undefined) delete process.env["EVOL_CONFIG_DIR"];
		else process.env["EVOL_CONFIG_DIR"] = before;
	}
}

function digest(...roots: string[]): string[] {
	const out: string[] = [];
	const walk = (dir: string) => {
		for (const name of readdirSync(dir).sort()) {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) walk(path);
			else out.push(`${path} ${createHash("sha256").update(readFileSync(path)).digest("hex")}`);
		}
	};
	for (const root of roots) walk(root);
	return out;
}

const probesOf = (l: Legacy): DoctorProbes => ({
	...defaultProbes(l.root, l.env),
	home: l.home,
	nodeVersion: "24.20.0",
	platform: "linux",
	protectedSupport: () => ({ ok: true }),
	engram: async () => ({ reachable: true, contract: true }),
	tools: () => [],
	piVersion: () => "1.8.0",
	git: () => ({ available: true, insideRepo: true, dirty: false }),
	reviewBinary: () => false,
});

test("the 0.5 project loads: legacy discipline ids resolve, memory.wing is accepted and cycle history is kept", async (t) => {
	const l = legacyProject(t);
	const ctx = loadContext(l.root, { controllerDir: l.controller });
	assert.equal(ctx.state.ciclo, 3);
	assert.deepEqual(ctx.state.ciclos.map((c) => c.ciclo), [1, 2]);
	assert.equal(ctx.state.projectId, PROJECT_ID);
	// the ids are canonicalized when the configuration is read; the project's own file keeps what the person wrote
	assert.deepEqual(ctx.config.modules[0]?.disciplinas, ["BDD", "OAPIDD", "OBSDD"]);
	assert.equal(ctx.registry.get("ODD_API")?.id, "OAPIDD");
	assert.equal(ctx.registry.get("ODD_OBS")?.id, "OBSDD");
	assert.match(readFileSync(join(l.root, "evol.config.json"), "utf8"), /"ODD_API","ODD_OBS"/);
});

test("the original gate log verifies with the adopted 0.5 key and the next approval chains onto it", async (t) => {
	const l = legacyProject(t);
	await withLegacyEnv(l, () => {
		const ctx = { stateDir: l.controller, projectId: PROJECT_ID, workspace: l.root };
		assert.deepEqual(verifyGate(ctx), { ok: true, entries: 4, anchored: false });
		const before = readFileSync(join(l.root, ".evol", "gate-log.jsonl"), "utf8");
		const entry = approveWithController(ctx, { phase: "spec", approver: "persona", artifacts: {}, ciclo: 3 });
		assert.equal(entry.seq, 4);
		const after = readFileSync(join(l.root, ".evol", "gate-log.jsonl"), "utf8");
		assert.ok(after.startsWith(before), "the four original lines are untouched byte for byte");
		assert.deepEqual(verifyGate(ctx), { ok: true, entries: 5, anchored: true });
	});
});

test("status, resume, the journal and doctor read the 0.5 project without writing a single byte", async (t) => {
	const l = legacyProject(t);
	const before = digest(l.root, l.configDir);
	await withLegacyEnv(l, async () => {
		const ctx = loadContext(l.root, { controllerDir: l.controller });
		assert.equal(statusReport(ctx).phase, "spec");
		const events = journalRead(l.root);
		assert.deepEqual(events.map((e) => e.type), ["project-adopted", "approved", "checkpoint"]);
		assert.equal(resume(l.root).heredado, CHECKPOINT, "the 0.5 checkpoint is read as it is");
		await runDoctor(probesOf(l));
	});
	assert.deepEqual(digest(l.root, l.configDir), before);
});

test("doctor warns, never fails, about what does not migrate: memory.wing and the 0.5 checkpoint", async (t) => {
	const l = legacyProject(t);
	const report = await withLegacyEnv(l, () => runDoctor(probesOf(l)));
	const wing = report.checks.find((c) => c.id === "compat-wing");
	const checkpoint = report.checks.find((c) => c.id === "compat-checkpoint");
	assert.equal(wing?.estado, "aviso");
	assert.equal(checkpoint?.estado, "info");
	assert.equal(report.checks.filter((c) => c.estado === "fallo").some((c) => c.id.startsWith("compat")), false);
	const clean = legacyProject(t, { memory: {} });
	const quiet = await withLegacyEnv(clean, () => runDoctor(probesOf(clean)));
	assert.equal(quiet.checks.find((c) => c.id === "compat-wing"), undefined, "no wing, no warning");
});

test("key location: EVOL_CONFIG_DIR wins, then XDG_CONFIG_HOME, then ~/.config; the product's own folder is never the 0.5 one", () => {
	assert.equal(legacyKeyDir({ EVOL_CONFIG_DIR: resolve("/a"), XDG_CONFIG_HOME: resolve("/b") }), join(resolve("/a"), "keys"));
	assert.equal(legacyKeyDir({ XDG_CONFIG_HOME: resolve("/b") }), join(resolve("/b"), "evol", "keys"));
	assert.ok(legacyKeyDir({}).endsWith(join(".config", "evol", "keys")));
});

test("0.5 memory topics (odd/<feature>/tasks) are read through the memory port, read-only; an unreachable Engram gives null, not an error", async () => {
	const seen: string[] = [];
	const port: MemoryPort = {
		save: async () => { throw new Error("a compatibility read must never save"); },
		search: async (query, project) => {
			seen.push(`${project}:${query}`);
			return [{ id: 1, title: "odd", content: "tarea", topic_key: query } as never];
		},
	};
	const found = await readLegacyOdd(port, "evol-legacy-1", "mi-feature");
	assert.equal(found?.length, 1);
	assert.deepEqual(seen, ["evol-legacy-1:odd/mi-feature/tasks"]);
	assert.equal(await readLegacyOdd({ ...port, search: async () => null }, "p", "f"), null);
});
