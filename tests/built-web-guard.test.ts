import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { builtWebPaths } from "../scripts/verify-package-files.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

// #3378: the release guard must fail on what npm packs, not on what is on disk.
// Runs against a scratch copy of the package without web/tower/.npmignore.
test("--with-built-web exits 1 naming web/tower/dist/index.html when npm pack excludes it", () => {
	const dir = mkdtempSync(join(tmpdir(), "gentle-pi-built-web-guard-"));
	try {
		cpSync(root, dir, {
			recursive: true,
			filter: (source) => {
				const rel = relative(root, source).split(sep).join("/");
				const top = rel.split("/")[0];
				return top !== ".git" && top !== ".worktrees" && !rel.split("/").includes("node_modules")
					&& rel !== "web/tower/.npmignore" && rel !== "web/tower/dist" && !rel.startsWith("web/tower/dist/");
			},
		});
		mkdirSync(join(dir, "web", "tower", "dist"), { recursive: true });
		writeFileSync(join(dir, "web", "tower", "dist", "index.html"), "<!doctype html>\n");
		for (const path of builtWebPaths.filter((p) => p !== "web/tower/dist/index.html")) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), "x\n");
		}
		const result = spawnSync(process.execPath, ["scripts/verify-package-files.mjs", "--with-built-web"], { cwd: dir, encoding: "utf8" });
		assert.equal(result.status, 1, result.stderr);
		assert.equal(result.stdout, "");
		assert.match(result.stderr, /npm pack excludes them:\n- web\/tower\/dist\/index\.html\n/);
		for (const path of builtWebPaths) assert.ok(result.stderr.includes(`- ${path}\n`), `${path} is named`);
	} finally { rmSync(dir, { recursive: true, force: true }); }
});
