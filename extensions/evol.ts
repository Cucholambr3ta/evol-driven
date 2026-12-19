import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { EVOL_TOOLS, runEvolTool } from "../lib/evol/agent-tools.ts";
import { UserError } from "../lib/evol/errors.ts";
import { evolToolCallVerdict } from "../lib/evol/guard.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { createMemoryTools } from "../lib/evol/memory/tools.ts";
import type { ToolContext } from "../lib/evol/memory/tools.ts";
import { findProjectRoot } from "../lib/evol/paths.ts";
import { loadContext } from "../lib/evol/pipeline.ts";
import { loadState } from "../lib/evol/state.ts";
import { codeIntelPipelineProviders } from "../lib/evol/providers.ts";
import { runSessionCommand, SESSION_COMMANDS, sessionSummary } from "../lib/evol/session-commands.ts";
import type { SessionCommand } from "../lib/evol/session-commands.ts";
import { appendSystemPromptOnce } from "../lib/append-system-prompt.ts";
import { codemodeReaches, hideBehindCodemode } from "../lib/hidden-tools.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";
import { oddPhaseForEvol } from "../lib/evol-odd-phase-alias.ts";
import { oddPhaseRegistry } from "../lib/odd-phase.ts";

// The evol extension (E7, T2). It exposes the evol core to the agent as Pi tools and nothing else: every tool is
// read-only (lib/evol/agent-tools.ts) and the three memory tools only talk to the memory mirror and to Engram's own
// tools. There is no tool, command or hook here that approves a phase or advances the pipeline: those are acts of the
// person at a terminal (`evol-driven approve`, `evol-driven next`) and the gate lives outside this process (D12, D22).
// Outside an evol project (no evol.config.json above the working directory) the tools are switched off.

const MEMORY_TOOL_NAMES = ["evol_memoria_estado", "evol_memoria_sincronizar", "evol_memoria_confirmar"] as const;
const ALL_TOOL_NAMES = [...Object.keys(EVOL_TOOLS), ...MEMORY_TOOL_NAMES];

const text = (value: string, details: Record<string, unknown> = {}) => ({ content: [{ type: "text" as const, text: value }], details });

/** Points the translator at the project's language (D5): `locale` of evol.config.json, else the system locale. */
function translateFor(env: NodeJS.ProcessEnv, root: string, configured?: string): void {
	setTranslator(translatorFromEnv({ env, projectRoot: root, ...(configured ? { configured } : {}) }));
}

function projectRootOf(cwd: string, env: NodeJS.ProcessEnv): string {
	const root = findProjectRoot(cwd);
	if (root === null) {
		setTranslator(translatorFromEnv({ env }));
		throw new UserError("cli.no_project", { cwd });
	}
	return root;
}

/**
 * D55: the prompt label follows the pipeline phase through the legacy ODD phase registry. It is inferred (tool activity
 * can still refine it) and best-effort: the phase of record is `.evol/state.json`, never this label.
 */
function reportPhaseLabel(root: string, sessionId: string | undefined): void {
	try {
		const odd = oddPhaseForEvol(loadState(root).currentPhase);
		if (odd) oddPhaseRegistry.infer(sessionId, odd);
	} catch {
		// a missing or damaged state must not break the session; `evol_status` reports it
	}
}

export default function evolExtension(pi: ExtensionAPI, env: NodeJS.ProcessEnv = process.env): void {
	// Tool descriptions are declared once per run, before any project is known: they follow the system locale (D5).
	const describe = translatorFromEnv({ env });
	for (const [name, tool] of Object.entries(EVOL_TOOLS)) {
		pi.registerTool({
			name,
			label: name.replaceAll("_", " "),
			description: describe.t(tool.descriptionKey),
			parameters: tool.input as never,
			// R14: the declarations leave the per-turn prompt while codemode reaches them; without codemode they stay declared.
			prepareLoadout: hideBehindCodemode(name),
			async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
				const root = projectRootOf(ctx.cwd, env);
				const pipeline = loadContext(root, { providers: codeIntelPipelineProviders });
				translateFor(env, root, pipeline.config.locale);
				try {
					const result = await runEvolTool(name, params, pipeline);
					return text(JSON.stringify(result ?? null), { tool: name });
				} catch (error) {
					if (error instanceof UserError) throw error;
					throw new UserError("tool.failed", { name });
				}
			},
		});
	}

	// The memory tools take the project root when they are built, and the root is only known per session: each one
	// finds it at call time and delegates to the definition of lib/evol/memory/tools.ts.
	for (const definition of createMemoryTools("")) {
		pi.registerTool({
			name: definition.name,
			label: definition.name.replaceAll("_", " "),
			description: definition.description,
			parameters: definition.parameters as never,
			prepareLoadout: hideBehindCodemode(definition.name),
			async execute(toolCallId, params, signal, onUpdate, ctx) {
				const root = projectRootOf(ctx.cwd, env);
				translateFor(env, root);
				const live = createMemoryTools(root).find((tool) => tool.name === definition.name);
				if (!live) throw new UserError("tool.unknown", { name: definition.name });
				return live.execute(toolCallId, params as Record<string, unknown>, signal, onUpdate, ctx as unknown as ToolContext);
			},
		});
	}

	// The commands of the person. They show their result as a notification and never approve or advance (D12).
	for (const name of SESSION_COMMANDS) {
		pi.registerCommand(name, {
			description: describe.t(name === "evol" ? "cmd.help.title" : `cmd.help.${name.replace("evol-", "")}`),
			handler: async (args, ctx) => {
				try {
					const root = findProjectRoot(ctx.cwd);
					if (root !== null) translateFor(env, root);
					const lines = await runSessionCommand(name as SessionCommand, args, { cwd: ctx.cwd, env });
					ctx.ui.notify(lines.join("\n"), "info");
				} catch (error) {
					if (!(error instanceof UserError)) throw error;
					ctx.ui.notify(error.message, "warning");
				}
			},
		});
	}

	// Without a project the evol tools are not offered to the model; inside one they are. The summary informs and grants
	// nothing: no permission changes and no tool is enabled by it beyond the evol ones above.
	pi.on("session_start", (_event, ctx) => {
		const root = findProjectRoot(ctx.cwd);
		const active = pi.getActiveTools();
		const next = root !== null ? [...new Set([...active, ...ALL_TOOL_NAMES])] : active.filter((name) => !ALL_TOOL_NAMES.includes(name));
		if (next.length !== active.length || next.some((name, index) => name !== active[index])) pi.setActiveTools(next);
		if (root !== null) reportPhaseLabel(root, ctx.sessionManager?.getSessionId?.());
		if (root !== null && ctx.hasUI) {
			translateFor(env, root);
			const lines = sessionSummary(ctx.cwd);
			if (lines.length > 0) ctx.ui.notify(lines.join("\n"), "info");
		}
	});

	// The registry is cleared at turn boundaries, so the label is reported again when a turn starts.
	pi.on("agent_start", (_event, ctx) => {
		const root = findProjectRoot(ctx.cwd);
		if (root !== null) reportPhaseLabel(root, ctx.sessionManager?.getSessionId?.());
	});

	// One line tells the model where the hidden tools went, only while they are hidden in an evol project.
	pi.on("before_agent_start", (event, ctx) => {
		const selected = event.systemPromptOptions?.selectedTools;
		const root = findProjectRoot(ctx.cwd);
		if (root === null || !codemodeReaches(selected) || !selected?.includes("evol_status")) return undefined;
		translateFor(env, root);
		appendSystemPromptOnce(event.systemPromptOptions, translatorFromEnv({ env, projectRoot: root }).t("tool.route"));
		return undefined;
	});

	// Complements the external controls of the gate (D22): it is not the boundary, the sandbox and the controller are.
	pi.on("tool_call", (event, ctx) => {
		const root = findProjectRoot(ctx.cwd);
		if (root === null) return undefined;
		translateFor(env, root);
		const reason = evolToolCallVerdict(event.toolName, event.input, root, ctx.cwd);
		return reason === undefined ? undefined : { block: true, reason };
	});
}
