import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import test from "node:test";
import { readAuditorConfig } from "../lib/evol/skills/reader/config.ts";
import { auditorConfigPath } from "../lib/evol/skills/dirs.ts";
import { sandbox } from "./fixtures/evol-skills.ts";

function configure(t: test.TestContext, reader: Record<string, unknown>) {
	const s = sandbox(t);
	mkdirSync(dirname(auditorConfigPath(s.paths)), { recursive: true });
	writeFileSync(auditorConfigPath(s.paths), JSON.stringify({ version: 1, lectores: [{ id: "r", tipo: "api", modelo: "m", ...reader }] }));
	return s.paths;
}

test("D57: a reader that is not on this machine is refused unless the person declares it remote", (t) => {
	assert.throws(() => readAuditorConfig(configure(t, { url: "https://integrate.api.nvidia.com/v1", claveEnv: "K" })), (e: Error) => /not_local/.test((e as { code?: string }).code ?? e.message));
});

test("D57: a declared remote reader needs https and a key; loopback keeps working as before", (t) => {
	const bad = (reader: Record<string, unknown>) => assert.throws(() => readAuditorConfig(configure(t, { remoto: true, ...reader })), (e: Error) => /remote_needs_https_key/.test((e as { code?: string }).code ?? e.message));
	bad({ url: "http://integrate.api.nvidia.com/v1", claveEnv: "K" });
	bad({ url: "https://integrate.api.nvidia.com/v1" });
	assert.equal(readAuditorConfig(configure(t, { remoto: true, url: "https://integrate.api.nvidia.com/v1", claveEnv: "K" }))?.[0]?.remoto, true);
	assert.equal(readAuditorConfig(configure(t, { url: "http://127.0.0.1:12434/v1" }))?.length, 1);
});
