#!/usr/bin/env node
// Reproducible check of the built Tower web app against the real tower server (ET5).
// Optional tools, detected at run time (D8): playwright-core, axe-core and a Chromium. Not dependencies of the package.
//   TOWER_VERIFY_MODULES=<dir with node_modules/{playwright-core,axe-core}>  TOWER_VERIFY_CHROMIUM=<binary>
//   node --experimental-strip-types scripts/verify-tower-web.mjs [--out <report.json>]
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const modules = process.env.TOWER_VERIFY_MODULES;
const chromium_path = process.env.TOWER_VERIFY_CHROMIUM;
const fail = (m) => { console.error(`verify-tower-web: ${m}`); process.exit(2); };
if (!modules || !existsSync(join(modules, "node_modules", "playwright-core")) || !existsSync(join(modules, "node_modules", "axe-core"))) fail("set TOWER_VERIFY_MODULES to a folder whose node_modules has playwright-core and axe-core");
if (!chromium_path || !existsSync(chromium_path)) fail("set TOWER_VERIFY_CHROMIUM to a Chromium or chrome-headless-shell binary");
if (!existsSync(join(root, "web/tower/dist/index.html"))) fail("build first: pnpm --dir web/tower build");
const require = createRequire(join(modules, "package.json"));
const { chromium } = require("playwright-core");
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const { startTowerServer } = await import("../lib/tower-server.ts");
const { writeTowerSnapshot } = await import("../lib/tower-hub.ts");
const { buildTowerSnapshot } = await import("../lib/tower-snapshot.ts");

const hub = mkdtempSync(join(tmpdir(), "tower-verify-"));
const now = Date.now();
const mk = (id, name, extra, agents = [], todos = []) => buildTowerSnapshot({ sessionId: id, sessionName: name, cwd: "/w/demo", stats: { cost: 0.42, input: 1, output: 1 }, todos, agents, now, models: [{ model: "m1", cost: 0.4, tokens: 2000 }], ...extra });
writeTowerSnapshot(hub, mk("a1", "piso uno", { phase: "implementing", permission: "normal", review: "on" }, [{ id: "h1", agent: "worker", status: "running", lastStep: "run tests" }, { id: "h2", agent: "review", status: "running" }], [{ id: 1, title: "Primera", status: "done" }, { id: 2, title: "Segunda", status: "blocked" }]));
writeTowerSnapshot(hub, mk("b2", "piso dos", { waiting: true }));
const server = await startTowerServer({ hubDir: hub, webDir: join(root, "web/tower/dist"), token: "tok", pollMs: 100 });
const origin = `http://127.0.0.1:${server.port}`;
const url = `${origin}/tok/`;
const report = { origin: "local", viewports: [], checks: {}, axe: [], http: [], errors: [], external: [] };
const browser = await chromium.launch({ executablePath: chromium_path });
// Mermaid's temporary elements trip the strict CSP by design (documented in ET4); nothing else may.
// The Engram window answers 404 when no Engram runs (this check starts none): the app shows its own message, and only those routes may do so.
const knownNoise = /Applying inline style violates|Failed to load resource: the server responded with a status of 404/;

async function audit(page, label) {
	await page.evaluate(axeSource);
	const result = await page.evaluate(async () => ({ overflow: document.documentElement.scrollWidth - innerWidth, wide: [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 5).map((e) => `${e.tagName.toLowerCase()}#${e.id}.${e.className}`), axe: await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] } }) }));
	report.axe.push({ label, violations: result.axe.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(" ")).slice(0, 3) })) });
	assert.ok(result.overflow <= 1, `${label}: horizontal overflow ${result.overflow}px by ${result.wide.join(", ")}`);
	assert.deepEqual(result.axe.violations.map((v) => v.id), [], `${label}: axe violations`);
}

try {
	for (const [width, height] of [[1280, 800], [375, 812]]) for (const theme of ["light", "dark"]) {
		const lang = theme === "light" ? "es" : "en";
		const ctx = await browser.newContext({ viewport: { width, height }, locale: lang, colorScheme: theme, reducedMotion: "reduce" });
		await ctx.addInitScript(([t, l]) => { try { localStorage.setItem("evol-tower-theme", t); localStorage.setItem("evol-tower-language", l); localStorage.setItem("evol-tower-tour", "off"); } catch { /* ignore */ } }, [theme, lang]);
		const page = await ctx.newPage();
		const tag = `${width}x${height} ${theme}/${lang}`;
		page.on("console", (m) => { if (m.type() === "error" && !knownNoise.test(m.text())) report.errors.push(`${tag}: ${m.text()}`); });
		page.on("response", (r) => { if (r.status() >= 400) report.http.push(`${tag}: ${r.status()} ${r.url().replace(origin, "").replace(/tok/, "<token>")}`); });
		page.on("pageerror", (e) => report.errors.push(`${tag}: ${e.message}`));
		page.on("request", (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith("data:")) report.external.push(r.url()); });
		console.error(`start ${tag}`);
		const response = await page.goto(url);
		assert.match(response.headers()["content-security-policy"] ?? "", /default-src 'self'/);
		await page.waitForSelector("#floorbar button");
		await page.waitForFunction(() => [...document.querySelectorAll("image")].every((i) => i.getAttribute("href")));
		assert.equal(await page.locator("html").getAttribute("lang"), lang);
		assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
		await audit(page, `${tag} building`);
		// keyboard: 5 selects Revisión, Enter opens its panel, Escape closes it and returns focus
		await page.keyboard.press("5");
		assert.equal(await page.evaluate(() => document.activeElement?.dataset.room), "revision");
		await page.keyboard.press("Enter");
		await page.waitForSelector("#room-panel:not([hidden])");
		await audit(page, `${tag} room panel`);
		await page.keyboard.press("Escape");
		assert.equal(await page.locator("#room-panel").isHidden(), true);
		assert.equal(await page.evaluate(() => document.activeElement?.dataset.room), "revision");
		// each dialog opens modal, passes axe, and Escape closes it
		for (const [button, dlg] of [["#actions button.primary", "#intercom"], ["#actions button:nth-of-type(3)", "#library"], ["#actions button:nth-of-type(5)", "#consumption"]]) {
			await page.locator(button).first().click();
			await page.waitForSelector(`${dlg}[open]`);
			await audit(page, `${tag} ${dlg}`);
			await page.keyboard.press("Escape");
			assert.equal(await page.locator(dlg).count(), 0, `${dlg} closes with Escape`);
		}
		await page.keyboard.press("?");
		await page.waitForSelector("#tour[open]");
		await audit(page, `${tag} tour`);
		await page.keyboard.press("Escape");
		report.viewports.push(tag);
		console.error(`ok ${tag}`);
		await ctx.close();
	}
	// connection loss: the notice appears after 4 s and the last floors stay on screen
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
	await ctx.addInitScript(() => localStorage.setItem("evol-tower-tour", "off"));
	const page = await ctx.newPage();
	await page.goto(url);
	await page.waitForSelector("#floorbar button");
	await server.close();
	await page.waitForSelector("#offline:not([hidden])", { timeout: 15000 });
	assert.ok(await page.locator("#floorbar button").count() >= 2);
	report.checks.offlineNotice = true;
	await ctx.close();
	assert.deepEqual(report.http.filter((x) => !/ 404 \/<token>\/api\/memory\/(search|review)\?/.test(x)), [], "unexpected HTTP errors");
	assert.deepEqual(report.errors, [], "console/page errors");
	assert.deepEqual(report.external, [], "external requests");
	report.passed = true;
	console.log(`PASS: ${report.viewports.length} views (2 sizes × light/dark × es/en), axe 0 violations in ${report.axe.length} states, keyboard, dialogs, offline notice, no external requests`);
} catch (e) {
	report.failure = String(e.stack ?? e);
	console.error(report.failure);
	process.exitCode = 1;
} finally {
	await browser.close();
	await server.close().catch(() => {});
	rmSync(hub, { recursive: true, force: true });
	const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : undefined;
	if (out) writeFileSync(out, JSON.stringify(report, null, 2));
	process.exit(process.exitCode ?? 0);
}
