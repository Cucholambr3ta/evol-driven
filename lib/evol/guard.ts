// The `tool_call` guard of the extension (E7, T4). It COMPLEMENTS the external controls of the gate; it is not a
// security boundary (D22): the agent runs in the same process as the extension, and a bash command can be written in
// more ways than any pattern can list. The boundary is the OS sandbox plus the trusted controller (D40). This guard
// only stops the obvious paths early and says why, so an honest agent learns the rule instead of probing it.
//   1. A shell command that runs `approve` or `next` of evol-driven (or its heritage names).
//   2. A write, edit or shell redirection that targets the files the gate and the pipeline own.
import { isAbsolute, join, relative, resolve } from "node:path";
import { t } from "./i18n.ts";
import { CONFIG_FILE, EVOL_DIR } from "./paths.ts";

/** Files the agent must not write. The configuration changes only by an act of the person (D43). */
export const PROTECTED_FILES = [
	join(EVOL_DIR, "gate-log.jsonl"),
	join(EVOL_DIR, "state.json"),
	join(EVOL_DIR, "plan-interrogado.json"),
	join(EVOL_DIR, "journal.jsonl"),
	CONFIG_FILE,
];

const SHELL_TOOLS = new Set(["bash", "shell", "execute_bash", "run_command"]);
const WRITE_TOOLS = new Set(["write", "edit", "multi_edit", "multiedit", "apply_patch", "write_file", "edit_file", "str_replace_editor", "notebook_edit"]);
// `evol-driven approve`, `evol approve`, `evol-dev next`, `evol-driven evol next`, `evol-driven.mjs approve`...
const HUMAN_ACT = /(?:^|[\s;&|(`"'/])(?:evol-driven(?:\.mjs)?|evol-dev|evol|gentle-shell(?:\.mjs)?)(?:\s+(?:evol|--?\S+))*\s+(approve|next)\b/;
const WRITES_FILES = /(?:>>?|\btee\b|\bsed\s+(?:-\S*i|--in-place)|\bmv\b|\bcp\b|\brm\b|\btruncate\b|\bdd\b|\binstall\b|\bln\b)/;

function pathsOf(input: unknown): string[] {
	if (!input || typeof input !== "object") return [];
	const record = input as Record<string, unknown>;
	return ["path", "file_path", "filePath", "file", "target", "notebook_path"].map((key) => record[key]).filter((v): v is string => typeof v === "string");
}

const protectedMatch = (root: string, cwd: string, candidate: string): string | undefined => {
	const abs = isAbsolute(candidate) ? resolve(candidate) : resolve(cwd, candidate);
	const rel = relative(root, abs);
	return PROTECTED_FILES.find((file) => rel === file);
};

/** Why a tool call is refused, or undefined when this guard has nothing to say. `root` is the evol project root. */
export function evolToolCallVerdict(toolName: string, input: unknown, root: string, cwd: string = root): string | undefined {
	const name = toolName.toLowerCase();
	if (SHELL_TOOLS.has(name)) {
		const command = typeof (input as { command?: unknown } | null)?.command === "string" ? (input as { command: string }).command : "";
		const human = HUMAN_ACT.exec(command);
		if (human) return t("guard.human_act", { act: human[1] ?? "approve" });
		if (WRITES_FILES.test(command)) {
			const hit = PROTECTED_FILES.find((file) => command.includes(file) || command.includes(file.replaceAll("\\", "/")));
			if (hit) return t("guard.protected_file", { file: hit });
		}
		return undefined;
	}
	if (WRITE_TOOLS.has(name)) {
		for (const candidate of pathsOf(input)) {
			const hit = protectedMatch(root, cwd, candidate);
			if (hit) return t("guard.protected_file", { file: hit });
		}
	}
	return undefined;
}
