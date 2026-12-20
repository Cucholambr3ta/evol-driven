import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { detectLocale } from "../web/tower/src/i18n.ts";
import en from "../web/tower/src/lang/en.ts";
import es from "../web/tower/src/lang/es.ts";
import { floorState, helperRoom, orchestratorRoom } from "../web/tower/src/model.ts";
import type { TowerSnapshot, TowerSubagent } from "../web/tower/src/types.ts";

const webRoot = fileURLToPath(new URL("../web/tower/", import.meta.url));

const snap = (over: Partial<TowerSnapshot> = {}): TowerSnapshot => ({
	version: 1, sessionId: "s1", name: "piso", project: { cwd: "/p", name: "p" }, model: "m",
	context: { percent: null, window: 0 }, cost: { total: 0, input: 0, output: 0 },
	todos: [], subagents: [], updatedAt: 1, ...over,
});
const helper = (role: string, status = "running", lastStep?: string): TowerSubagent => ({ id: "h", role, name: role, status, ...(lastStep ? { lastStep } : {}), cost: 0, tokens: 0 });

test("es and en dictionaries have the same keys and no empty text", () => {
	assert.deepEqual(Object.keys(en).sort(), Object.keys(es).sort());
	for (const dict of [es, en]) for (const [key, value] of Object.entries(dict)) assert.notEqual(String(value).trim(), "", key);
});

test("locale: stored choice wins, then browser es/en, else Spanish", () => {
	assert.equal(detectLocale(["fr-FR"], "en"), "en");
	assert.equal(detectLocale(["en-US", "es"], null), "en");
	assert.equal(detectLocale(["fr-FR", "es-CL"], null), "es");
	assert.equal(detectLocale(["de"], null), "es");
	assert.equal(detectLocale([], "xx"), "es");
});

test("phases map to the seven Nexus rooms; evol phases only act as aliases", () => {
	assert.equal(orchestratorRoom(snap({ phase: "exploring" })), "planeacion");
	assert.equal(orchestratorRoom(snap({ phase: "researching" })), "biblioteca");
	assert.equal(orchestratorRoom(snap({ phase: "implementing" })), "taller");
	assert.equal(orchestratorRoom(snap({ phase: "checking" })), "laboratorio");
	assert.equal(orchestratorRoom(snap({ phase: "build" })), "taller");
	assert.equal(orchestratorRoom(snap({ phase: "qa" })), "laboratorio");
	assert.equal(orchestratorRoom(snap({ phase: "retro" })), "descanso");
	// no phase: planning room, or the workshop when a person is awaited
	assert.equal(orchestratorRoom(snap()), "planeacion");
	assert.equal(orchestratorRoom(snap({ waiting: true })), "taller");
	assert.equal(floorState(snap({ waiting: true })), "need");
});

test("helpers go to the room of their role; idle helpers rest", () => {
	assert.equal(helperRoom(helper("review-x")), "revision");
	assert.equal(helperRoom(helper("jd-a")), "revision");
	assert.equal(helperRoom(helper("verify")), "laboratorio");
	assert.equal(helperRoom(helper("explore", "running", "memory recall")), "biblioteca");
	assert.equal(helperRoom(helper("explore")), "planeacion");
	assert.equal(helperRoom(helper("worker", "running", "run tests")), "laboratorio");
	assert.equal(helperRoom(helper("worker")), "taller");
	assert.equal(helperRoom(helper("worker", "done")), "descanso");
});

test("web sources carry no Gentle brand nor Pixi, and the page has a strict CSP", () => {
	const files: string[] = [];
	const walk = (dir: string) => {
		for (const name of readdirSync(dir)) {
			if (name === "node_modules" || name === "dist" || name === "pnpm-lock.yaml") continue;
			const full = join(dir, name);
			if (statSync(full).isDirectory()) walk(full); else if (/\.(ts|css|html|json|yaml)$/.test(name)) files.push(full);
		}
	};
	walk(webRoot);
	assert.ok(files.length >= 8);
	for (const file of files) assert.doesNotMatch(readFileSync(file, "utf8"), /gentle|gentleman|pixi/i, file);
	const html = readFileSync(join(webRoot, "index.html"), "utf8");
	assert.match(html, /Content-Security-Policy/);
	assert.doesNotMatch(html, /unsafe-inline|unsafe-eval/);
});

test("nexus space: projection round-trips and every room anchor lies inside its own room", async () => {
	const { project, unproject, roomAt, standingPoint, ROOM_ORDER } = await import("../web/tower/src/nexus/space.ts");
	const { CUTAWAY } = await import("../web/tower/src/nexus/cutaway.ts");
	assert.equal(ROOM_ORDER.length, 7);
	assert.deepEqual([...ROOM_ORDER].sort(), ["biblioteca", "descanso", "laboratorio", "motor", "planeacion", "revision", "taller"]);
	assert.deepEqual(unproject(project([120, 70])), [120, 70]);
	for (const room of CUTAWAY.rooms) {
		assert.equal(roomAt(project(room.anchor)), room.id, room.id);
		// three occupants stand at three different places, all inside the room
		const spots = [0, 1, 2].map((k) => standingPoint(room.id as never, k));
		assert.equal(new Set(spots.map((p) => p.join(","))).size, 3, room.id);
		for (const p of spots) assert.equal(roomAt(p), room.id, `${room.id} ${p}`);
	}
	assert.equal(roomAt([0, 0]), undefined);
});

test("nexus occupants: orchestrator by phase, helpers by role, waiting flagged", async () => {
	const { occupants } = await import("../web/tower/src/nexus/occupants.ts");
	const people = occupants(snap({ phase: "checking", waiting: true, subagents: [helper("review-a"), helper("worker", "done")] }));
	assert.deepEqual(people.map((p) => [p.kind, p.room, p.waiting]), [["orchestrator", "laboratorio", true], ["helper", "revision", false], ["helper", "descanso", false]]);
});

test("every Nexus layer and the door sprite the floor draws exist in public/", () => {
	const names = JSON.parse(JSON.stringify(readFileSync(join(webRoot, "src/nexus/cutaway.ts"), "utf8").match(/"name": "([^"]+)"/g)));
	assert.ok(names.length >= 20);
	for (const n of names) {
		const file = n.replace(/"name": "|"/g, "");
		assert.ok(statSync(join(webRoot, "public/nexus/cutaway", `${file}.png`)).isFile(), file);
	}
	assert.ok(statSync(join(webRoot, "public/nexus/puertas/frame_00001.png")).isFile());
});

test("markdown renderer escapes everything and only links http(s)", async () => {
	const { renderMarkdown } = await import("../web/tower/src/markdown.ts");
	const html = renderMarkdown("# T\n<script>alert(1)</script> **b** [x](javascript:alert(1)) [ok](https://a.b/c)\n\n- [x] hecho\n\n```\n<i>\n```");
	assert.doesNotMatch(html, /<script|href="javascript:/);
	assert.match(html, /&lt;script&gt;/);
	assert.match(html, /<b>b<\/b>/);
	assert.match(html, /href="https:\/\/a\.b\/c" target="_blank" rel="noopener noreferrer"/);
	assert.match(html, /class="task"/);
	assert.match(html, /<pre><code>&lt;i&gt;<\/code><\/pre>/);
});

test("spend adds up models, projects and sessions; basic floors stay out of the per-session rows", async () => {
	const { spend, groupProjects } = await import("../web/tower/src/model.ts");
	const a = snap({ sessionId: "a", name: "A", cost: { total: 1.5, input: 0, output: 0 }, models: [{ model: "m1", cost: 1, tokens: 1000 }, { model: "m2", cost: 0.5, tokens: 10 }] });
	const b = snap({ sessionId: "b", name: "B", cost: { total: 0.5, input: 0, output: 0 }, models: [{ model: "m1", cost: 0.5, tokens: 500 }], basic: true });
	const s = spend(groupProjects([a, b]));
	assert.equal(s.sessions, 2);
	assert.equal(s.total, 2);
	assert.deepEqual(s.models, [{ model: "m1", cost: 1.5, tokens: 1500 }, { model: "m2", cost: 0.5, tokens: 10 }]);
	assert.deepEqual(s.projects, [{ id: "p", floors: 2, cost: 2 }]);
	assert.deepEqual(s.perSession.map((x) => x.name), ["A"]);
});
