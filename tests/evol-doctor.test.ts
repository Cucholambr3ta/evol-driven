import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { defaultProbes, renderReport, reportToJson, runDoctor, versionAtLeast } from "../lib/evol/doctor.ts";
import type { DoctorProbes, DoctorReport } from "../lib/evol/doctor.ts";
import { logPath } from "../lib/evol/gate.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { initState } from "../lib/evol/state.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

const KEY = "ab".repeat(32);

/** Every file and folder under the given roots, with a content hash and the mode: any write shows up as a difference. */
function snapshot(...roots: string[]): string[] {
	const out: string[] = [];
	const walk = (dir: string) => {
		for (const name of readdirSync(dir).sort()) {
			const path = join(dir, name);
			const stat = statSync(path);
			if (stat.isDirectory()) {
				out.push(`d ${path} ${(stat.mode & 0o777).toString(8)}`);
				walk(path);
			} else out.push(`f ${path} ${(stat.mode & 0o777).toString(8)} ${createHash("sha256").update(readFileSync(path)).digest("hex")}`);
		}
	};
	for (const root of roots) {
		out.push(`r ${root}`);
		walk(root);
	}
	return out;
}

interface Fixture {
	root: string;
	controller: string;
	legacy: string;
	home: string;
	env: NodeJS.ProcessEnv;
	projectId: string;
}

/** An evol project with its key ONLY in the evol 0.5 location: the case where an eager read would copy it. */
function fixture(t: test.TestContext, options: { configExtra?: Record<string, unknown>; key?: "legacy" | "controller" | "none" } = {}): Fixture {
	const base = mkdtempSync(join(tmpdir(), "evol-doctor-"));
	t.after(() => rmSync(base, { recursive: true, force: true }));
	const root = join(base, "project");
	const controller = join(base, "controller");
	const legacy = join(base, "legacy-config");
	const home = join(base, "home");
	for (const dir of [root, controller, legacy, home]) mkdirSync(dir, { recursive: true });
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, locale: "en", modules: [{ name: "app", disciplinas: ["BDD"] }], ...(options.configExtra ?? {}) }));
	const state = initState(root);
	const keys = options.key ?? "legacy";
	if (keys === "legacy") {
		mkdirSync(join(legacy, "keys"), { recursive: true });
		writeFileSync(join(legacy, "keys", `${state.projectId}.key`), KEY, { mode: 0o600 });
	} else if (keys === "controller") {
		mkdirSync(join(controller, "keys"), { recursive: true });
		writeFileSync(join(controller, "keys", `${state.projectId}.key`), KEY, { mode: 0o600 });
	}
	// The engram project file is part of a healthy project; doctor must not create it.
	mkdirSync(join(root, ".engram"), { recursive: true });
	writeFileSync(join(root, ".engram", "config.json"), JSON.stringify({ project_name: `evol-${state.projectId}` }));
	return { root, controller, legacy, home, projectId: state.projectId, env: { EVOL_DRIVEN_CONTROLLER_DIR: controller, EVOL_CONFIG_DIR: legacy, HOME: home, LANG: "en_US.UTF-8" } };
}

function probes(f: Fixture, over: Partial<DoctorProbes> = {}): DoctorProbes {
	return {
		...defaultProbes(f.root, f.env),
		home: f.home,
		nodeVersion: "24.20.0",
		platform: "linux",
		protectedSupport: () => ({ ok: true }),
		engram: async () => ({ reachable: true, contract: true }),
		tools: () => [],
		piVersion: () => "1.8.0",
		git: () => ({ available: true, insideRepo: true, dirty: false }),
		reviewBinary: () => false,
		...over,
	};
}

/** The gate reads the evol 0.5 key location from the process environment; set it for the duration of one run. */
async function withLegacyEnv<T>(f: Fixture, run: () => Promise<T>): Promise<T> {
	const before = process.env["EVOL_CONFIG_DIR"];
	process.env["EVOL_CONFIG_DIR"] = f.legacy;
	try {
		return await run();
	} finally {
		if (before === undefined) delete process.env["EVOL_CONFIG_DIR"];
		else process.env["EVOL_CONFIG_DIR"] = before;
	}
}

const byId = (report: DoctorReport, id: string) => report.checks.find((c) => c.id === id);

test("doctor writes nothing: project, controller, evol 0.5 key folder and home are identical before and after (E10 criterion)", async (t) => {
	const f = fixture(t, { configExtra: { memory: { wing: "old" } } });
	writeFileSync(join(f.root, ".evol", "checkpoint.md"), "# old checkpoint\n");
	const before = snapshot(f.root, f.controller, f.legacy, f.home);
	const report = await withLegacyEnv(f, () => runDoctor(probes(f)));
	assert.deepEqual(snapshot(f.root, f.controller, f.legacy, f.home), before, "no file or folder was created, changed or removed");
	assert.equal(byId(report, "clave")?.estado, "ok");
	assert.equal(byId(report, "clave")?.params?.where, "legacy", "the 0.5 key was used where it is, not copied");
	assert.equal(byId(report, "gate")?.estado, "ok");
});

test("the report never contains the gate key, in text or in JSON", async (t) => {
	const f = fixture(t);
	const report = await withLegacyEnv(f, () => runDoctor(probes(f)));
	const everything = `${renderReport(report).join("\n")}\n${reportToJson(report)}`;
	assert.ok(!everything.includes(KEY));
	assert.ok(!everything.includes(Buffer.from(KEY, "hex").toString("base64")));
	const parsed = JSON.parse(reportToJson(report)) as { healthy: boolean; checks: { id: string; estado: string; key: string; mensaje: string }[] };
	assert.equal(parsed.healthy, true);
	assert.ok(parsed.checks.every((c) => typeof c.key === "string" && c.mensaje.length > 0));
});

test("a healthy setup reports ok across the board; outside a project it only notes that", async (t) => {
	const f = fixture(t, { key: "controller" });
	const report = await runDoctor(probes(f));
	assert.equal(report.healthy, true);
	for (const id of ["node", "pi", "modo-protegido", "engram", "git", "proyecto", "agentes", "memoria-proyecto", "clave", "gate"]) assert.equal(byId(report, id)?.estado, "ok", id);
	const outside = await runDoctor(probes(f, { cwd: f.home }));
	assert.equal(byId(outside, "proyecto")?.estado, "info");
	assert.equal(outside.healthy, true);
});

test("each failure is reported with its own state: old Node and Pi, no sandbox and a missing key fail; Engram, provider and git warn or note", async (t) => {
	const none = fixture(t, { key: "none" });
	const bad = await runDoctor(
		probes(none, { nodeVersion: "22.19.0", piVersion: () => "1.1.0", protectedSupport: () => ({ ok: false, reason: "protected.reason.no_bwrap" }), engram: async () => ({ reachable: false }), git: () => ({ available: false, insideRepo: false, dirty: false }) }),
	);
	assert.equal(bad.healthy, false);
	for (const id of ["node", "pi", "modo-protegido", "clave"]) assert.equal(byId(bad, id)?.estado, "fallo", id);
	assert.equal(byId(bad, "engram")?.estado, "aviso");
	assert.equal(byId(bad, "git")?.estado, "aviso");
	assert.equal(byId(bad, "proveedor")?.estado, "aviso", "no provider configured in the empty home");
	assert.equal(byId(bad, "gate"), undefined, "no gate verdict without a key");
	const remote = await runDoctor(probes(none, { engram: async () => ({ reachable: false, skippedRemote: "engram.example.test" }) }));
	assert.equal(byId(remote, "engram")?.estado, "info");
});

test("a provider is reported by name only; an open key mode warns; a tampered gate log fails", { skip: process.platform === "win32" ? "POSIX permission bits and symlinks" : false }, async (t) => {
	const f = fixture(t, { key: "controller" });
	mkdirSync(join(f.home, ".pi", "agent"), { recursive: true });
	writeFileSync(join(f.home, ".pi", "agent", "settings.json"), JSON.stringify({ defaultProvider: "anthropic", defaultModel: "claude-x", apiKey: "sk-secret-value" }));
	const report = await runDoctor(probes(f));
	assert.equal(byId(report, "proveedor")?.estado, "ok");
	assert.ok(!`${renderReport(report).join("\n")}${reportToJson(report)}`.includes("sk-secret-value"));
	chmodSync(join(f.controller, "keys", `${f.projectId}.key`), 0o644);
	assert.equal(byId(await runDoctor(probes(f)), "clave")?.estado, "aviso");
	mkdirSync(join(f.root, ".evol"), { recursive: true });
	writeFileSync(logPath(f.root), "this is not a gate log\n");
	const tampered = await runDoctor(probes(f));
	assert.equal(byId(tampered, "gate")?.estado, "fallo");
	assert.equal(tampered.healthy, false);
});

test("evol 0.5 leftovers are warnings and notes, never failures", async (t) => {
	const f = fixture(t, { key: "controller", configExtra: { memory: { wing: "legacy" } } });
	writeFileSync(join(f.root, ".evol", "checkpoint.md"), "# checkpoint\n");
	const report = await runDoctor(probes(f));
	assert.equal(byId(report, "compat-wing")?.estado, "aviso");
	assert.equal(byId(report, "compat-checkpoint")?.estado, "info");
	assert.equal(report.healthy, true);
});

test("optional tools and native review: a missing mandatory tool warns, native review needs both its binary and a sandbox", async (t) => {
	const f = fixture(t, { key: "controller" });
	const tool = (id: string, necesidad: "obligatoria" | "recomendada" | "opcional", ruta: string | null) => ({ id, necesidad, uso: "x", ruta, offPath: false });
	const missing = await runDoctor(probes(f, { tools: () => [tool("gitleaks", "obligatoria", null), tool("graphviz", "recomendada", "/usr/bin/dot")] }));
	assert.equal(byId(missing, "herramientas")?.estado, "aviso");
	assert.match(String(byId(missing, "herramientas")?.params?.missing), /gitleaks\*/);
	const optionalOnly = await runDoctor(probes(f, { tools: () => [tool("bandit", "opcional", null)] }));
	assert.equal(byId(optionalOnly, "herramientas")?.estado, "info");
	assert.equal(byId(await runDoctor(probes(f, { tools: () => [tool("git", "recomendada", "/usr/bin/git")] })), "herramientas")?.estado, "ok");
	assert.equal(byId(await runDoctor(probes(f)), "revision-nativa")?.estado, "info");
	assert.equal(byId(await runDoctor(probes(f, { reviewBinary: () => true })), "revision-nativa")?.estado, "ok");
	assert.equal(byId(await runDoctor(probes(f, { reviewBinary: () => true, protectedSupport: () => ({ ok: false, reason: "protected.reason.no_bwrap" }) })), "revision-nativa")?.estado, "aviso");
});

test("the Engram probe reads the loopback server only: 200 JSON is the contract, other answers are not, a remote URL is never contacted", async () => {
	const answers = new Map<string, { status: number; body: string }>([["/compatibility", { status: 200, body: JSON.stringify({ contract: 1 }) }]]);
	const hits: string[] = [];
	const server = createServer((req, res) => {
		hits.push(`${req.method} ${req.url}`);
		const answer = answers.get(req.url ?? "") ?? { status: 404, body: "" };
		res.writeHead(answer.status).end(answer.body);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	try {
		const port = (server.address() as { port: number }).port;
		const probe = defaultProbes(tmpdir(), {}).engram;
		assert.deepEqual(await probe({ ENGRAM_PORT: String(port) }), { reachable: true, contract: true });
		answers.set("/compatibility", { status: 200, body: "not json" });
		assert.deepEqual(await probe({ ENGRAM_PORT: String(port) }), { reachable: true, contract: false });
		answers.set("/compatibility", { status: 500, body: "" });
		assert.deepEqual(await probe({ ENGRAM_URL: `http://127.0.0.1:${port}` }), { reachable: true, contract: false });
		assert.ok(hits.every((h) => h === "GET /compatibility"), "only GET /compatibility");
		const before = hits.length;
		assert.deepEqual(await probe({ ENGRAM_URL: "http://engram.example.test:7437" }), { reachable: false, skippedRemote: "engram.example.test" });
		assert.equal(hits.length, before);
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
	assert.equal((await defaultProbes(tmpdir(), {}).engram({ ENGRAM_PORT: "1" })).reachable, false, "nothing listening: unreachable, no throw");
});

test("versionAtLeast compares numerically, not as text", () => {
	assert.ok(versionAtLeast("1.8.0", "1.2.0"));
	assert.ok(versionAtLeast("1.10.0", "1.2.0"));
	assert.ok(versionAtLeast("1.2.0", "1.2.0"));
	assert.ok(!versionAtLeast("1.1.9", "1.2.0"));
	assert.ok(versionAtLeast("2.0.0-beta.1", "1.9.9"));
});
