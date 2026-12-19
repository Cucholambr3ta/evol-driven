// A small TypeScript project used by the code-intelligence tests. Generated in a temporary folder, one per test.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type test from "node:test";

export const SAMPLE: Record<string, string> = {
	"src/a.ts": `import { greet } from "./b.js";

export class Base {
  hello(): string {
    return greet("x");
  }
}

export class Child extends Base {
  run(): string {
    return this.hello();
  }
}
`,
	"src/b.ts": `export function greet(name: string): string {
  return \`hi \${name}\`;
}
`,
	"src/c.ts": `import { Child } from "./a.js";

export const main = (): string => new Child().run();

export function unused(): number {
  return 1;
}
`,
	"tests/c.test.ts": `import { main } from "../src/c.js";

main();
`,
};

export function write(root: string, rel: string, content: string): void {
	mkdirSync(dirname(join(root, rel)), { recursive: true });
	writeFileSync(join(root, rel), content);
}

/** A fresh folder with the sample project (or `files`), removed when the test ends. */
export function project(t: test.TestContext, files: Record<string, string> = SAMPLE): string {
	const root = mkdtempSync(join(tmpdir(), "evol-ci-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	for (const [rel, content] of Object.entries(files)) write(root, rel, content);
	return root;
}

export function git(cwd: string, ...args: string[]): void {
	const result = spawnSync("git", args, {
		cwd,
		encoding: "utf8",
		env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" },
	});
	if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
}
