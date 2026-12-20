import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { gentleAiProcessEnvironment, minimalBinaryEnvironment } from "../lib/native-review-cli.ts";

// E2 (R3, R21): static and dynamic checks that the package does not talk to Gentle AI on its own.
const root = join(import.meta.dirname, "..");
const bin = fileURLToPath(new URL("../bin/gentle-shell.mjs", import.meta.url));
const roots: string[] = [];
after(() => roots.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function sources(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sources(path);
		return /\.(ts|mjs|js)$/.test(name) ? [path] : [];
	});
}
const shipped = ["bin", "extensions", "lib", "runtime", "scripts"].flatMap((dir) => sources(join(root, dir)));

// Every file that can open a network connection, with the reason it is allowed. A new one fails the test.
const NETWORK_ALLOWLIST: Record<string, string> = {
	"bin/gentle-shell.mjs": "update lookups, gated by update-policy (refused while updates are disabled)",
	"lib/gentle-shell-bundled.ts": "bundled-install release download, only reached by the gated upgrade/setup flows",
	"runtime/gentle-shell-bundled.mjs": "generated copy of lib/gentle-shell-bundled.ts",
	"scripts/main-channel.mjs": "release lookup, only reached by the gated update flows",
	"scripts/installer-downloads.mjs": "checksum-pinned installer downloads, explicit setup only",
	"scripts/gentle-ai-proxy.mjs": "proxy helper for the explicit gentle-ai install",
	"scripts/shell-snapshot.mjs": "local diagnostics script",
	"lib/voice-install.ts": "explicit voice asset install command",
	"lib/shell-usage.ts": "provider quota queries against the person's own provider accounts",
	"extensions/gentle-shell.ts": "provider quota queries (same as lib/shell-usage.ts)",
	"lib/evol/doctor.ts": "doctor reads the Engram server's /compatibility on loopback only; a non-local ENGRAM_URL is never contacted (E10/T2)",
	"runtime/evol/doctor.mjs": "generated copy of lib/evol/doctor.ts",
	"lib/tower-server.ts": "local loopback server",
	"runtime/tower-server.mjs": "generated copy of lib/tower-server.ts",
	"lib/agents-session-transport.ts": "local unix-socket/loopback transport between sessions",
	"lib/windows-session-transport.ts": "local named-pipe transport",
	"extensions/gentle-herdr-agent.ts": "local Herdr socket",
	"lib/evol/skills/reader/runner.ts": "skill audit reader (E4d): only the endpoint the person configures; no tools, no redirects, fails closed",
	"runtime/evol/skills/reader/runner.mjs": "generated copy of lib/evol/skills/reader/runner.ts",
};

test("static: only allowlisted files can open network connections", () => {
	const pattern = /\bfetch\(|https?\.request|https?\.get\(|net\.connect|new WebSocket|createConnection/;
	const found = shipped.filter((file) => pattern.test(readFileSync(file, "utf8"))).map((file) => relative(root, file).replaceAll("\\", "/"));
	assert.deepEqual(found.filter((file) => !(file in NETWORK_ALLOWLIST)), [], "new network-capable file: justify it in NETWORK_ALLOWLIST");
});

test("static: no telemetry sender, star prompt or trigger remains, and nothing targets gentle-ai.dev", () => {
	for (const file of shipped) {
		const text = readFileSync(file, "utf8");
		const name = relative(root, file);
		assert.doesNotMatch(text, /"telemetry",\s*"(?:runtime|trigger)"|telemetry runtime send|telemetry trigger/, `${name} spawns a telemetry sender`);
		assert.doesNotMatch(text, /STAR_PROMPT|createStarPromptExtension/, `${name} references the star prompt`);
		assert.doesNotMatch(text, /get_telemetry|set_telemetry|telemetry_changed|"gentle:telemetry"/, `${name} exposes a telemetry method`);
		// Schema identifiers (https://gentle-ai.dev/schema/...) are names, not destinations.
		for (const line of text.split("\n")) {
			if (line.includes("gentle-ai.dev") && !line.includes("gentle-ai.dev/schema/") && !/^\s*(\/\/|\*)/.test(line)) assert.fail(`${name}: ${line.trim()}`);
		}
	}
	for (const gone of ["extensions/runtime-metrics.ts", "extensions/gentle-star-prompt.ts", "lib/telemetry-trigger.ts", "contracts/telemetry", "lib/desktop-telemetry-service.ts", "lib/desktop-telemetry-watcher.ts", "lib/desktop-rpc-telemetry.ts"]) {
		assert.equal(existsSync(join(root, gone)), false, `${gone} is retired`);
	}
});

test("static: no install-time lifecycle script downloads anything", () => {
	const scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts as Record<string, string>;
	for (const hook of ["preinstall", "install", "postinstall", "prepare"]) assert.equal(scripts[hook], undefined, hook);
});

// Preload that records any non-loopback connection attempt through fetch, http(s), net or dns.
const PRELOAD = `
import { appendFileSync } from "node:fs";
import net from "node:net";
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
const log = process.env.NETLOG;
const local = (host) => !host || /^(localhost|127\\.|::1|\\[::1\\])/.test(String(host)) || String(host).startsWith("/");
const note = (kind, target) => { if (!local(target)) appendFileSync(log, kind + " " + target + "\\n"); };
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => { try { note("fetch", new URL(typeof input === "string" ? input : input.url ?? String(input)).hostname); } catch { note("fetch", String(input)); } return realFetch(input, init); };
for (const mod of [http, https]) for (const fn of ["request", "get"]) { const real = mod[fn]; mod[fn] = (...a) => { const o = a[0]; note(fn, typeof o === "string" ? new URL(o).hostname : o?.hostname ?? o?.host ?? o?.href); return real(...a); }; }
const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) { const o = a[0]; note("connect", typeof o === "object" && o ? (o.host ?? o.path) : undefined); return realConnect.apply(this, a); };
const realLookup = dns.lookup; dns.lookup = (host, ...a) => { note("dns", host); return realLookup(host, ...a); };
`;

test("dynamic: version, help, setup check and a plain launch make no external connection", () => {
	const dir = mkdtempSync(join(tmpdir(), "net-policy-"));
	roots.push(dir);
	const netlog = join(dir, "net.log");
	writeFileSync(netlog, "");
	const pi = join(dir, "fake-pi.sh");
	writeFileSync(pi, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo 1.6.0; fi\n`);
	chmodSync(pi, 0o755);
	const preload = `data:text/javascript,${encodeURIComponent(PRELOAD)}`;
	const env: NodeJS.ProcessEnv = {
		HOME: dir, USERPROFILE: dir, PATH: process.env.PATH, NETLOG: netlog, GENTLE_SHELL_PI: pi,
		NODE_OPTIONS: `--import=${preload}`, GENTLE_SHELL_GENTLE_AI_BIN: join(dir, "absent-gentle-ai"),
	};
	for (const args of [["--version"], ["--help"], ["setup", "--check", "--json"], ["-p", "hello"]]) {
		const result = spawnSync(process.execPath, [bin, ...args], { env, encoding: "utf8", input: "", timeout: 60000 });
		assert.notEqual(result.status, null, `${args.join(" ")} timed out`);
	}
	assert.equal(readFileSync(netlog, "utf8"), "", "no external connection was attempted");
	assert.equal(existsSync(join(dir, "absent-gentle-ai")), false, "no gentle-ai binary was created or run");
});

test("dynamic: the preload really records a non-loopback attempt (the check is not vacuous)", () => {
	const dir = mkdtempSync(join(tmpdir(), "net-policy-canary-"));
	roots.push(dir);
	const netlog = join(dir, "net.log");
	writeFileSync(netlog, "");
	const probe = join(dir, "probe.mjs");
	writeFileSync(probe, `try { await fetch("http://203.0.113.1:9/", { signal: AbortSignal.timeout(50) }); } catch {}`);
	spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(PRELOAD)}`, probe], { env: { ...process.env, NETLOG: netlog }, timeout: 20000 });
	assert.match(readFileSync(netlog, "utf8"), /^fetch 203\.0\.113\.1$/m);
});

test("the optional gentle-ai binary gets a minimal environment, without secrets or NODE_OPTIONS", () => {
	const base = {
		PATH: "/usr/bin", HOME: "/home/u", LANG: "es_CL.UTF-8", LC_ALL: "es_CL.UTF-8", GENTLE_SHELL_HOME: "/h",
		OPENAI_API_KEY: "sk-secret", ANTHROPIC_API_KEY: "secret", GITHUB_TOKEN: "ghp_secret", NPM_TOKEN: "secret",
		AWS_SECRET_ACCESS_KEY: "secret", NODE_OPTIONS: "--import=x", SSH_AUTH_SOCK: "/tmp/agent", HTTPS_PROXY: "http://p",
	};
	const minimal = minimalBinaryEnvironment(base);
	assert.deepEqual(Object.keys(minimal).sort(), ["GENTLE_SHELL_HOME", "HOME", "LANG", "LC_ALL", "PATH"]);
	const full = gentleAiProcessEnvironment(base);
	for (const secret of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GITHUB_TOKEN", "NPM_TOKEN", "AWS_SECRET_ACCESS_KEY", "NODE_OPTIONS", "SSH_AUTH_SOCK", "HTTPS_PROXY"]) {
		assert.equal(full[secret], undefined, `${secret} must not reach the binary`);
	}
	assert.equal(full.PATH, "/usr/bin");
});
