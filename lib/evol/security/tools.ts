import { t } from "../i18n.ts";
import { runBounded, runBoundedAsync } from "../process.ts";
import { readdirSync } from "node:fs";
import { dirname } from "node:path";
import { INSTALL_HINT, toolPath } from "../tools.ts";
import type { ToolName } from "../tools.ts";

/**
 * `siempre`: `evol security scan --ci` fails without it. `segun-proyecto`: required only when the
 * project has what it reads (Python, shell scripts, lock files). `opcional`: it only warns.
 */
export type Obligacion = "siempre" | "segun-proyecto" | "opcional";

export interface SecurityTool {
  tool: ToolName;
  obligatoria: Obligacion;
  /** Used by the skill audit too: without it every skill stays «no auditada». */
  auditaSkills: boolean;
}

export const SECURITY_TOOLS: readonly SecurityTool[] = [
  { tool: "gitleaks", obligatoria: "siempre", auditaSkills: true },
  { tool: "semgrep", obligatoria: "siempre", auditaSkills: true },
  { tool: "bandit", obligatoria: "segun-proyecto", auditaSkills: false },
  { tool: "shellcheck", obligatoria: "segun-proyecto", auditaSkills: false },
  { tool: "osv-scanner", obligatoria: "segun-proyecto", auditaSkills: false },
  { tool: "guarddog", obligatoria: "opcional", auditaSkills: false },
  { tool: "trivy", obligatoria: "segun-proyecto", auditaSkills: false },
  { tool: "checkov", obligatoria: "opcional", auditaSkills: false },
  { tool: "syft", obligatoria: "opcional", auditaSkills: false },
  { tool: "reuse", obligatoria: "opcional", auditaSkills: false },
  { tool: "schemathesis", obligatoria: "opcional", auditaSkills: false },
  { tool: "zaproxy", obligatoria: "opcional", auditaSkills: false },
  { tool: "testssl", obligatoria: "opcional", auditaSkills: false },
];


interface Probe {
  args: string[];
  /** The version out of the tool's output, or undefined. */
  parse: (out: string) => string | undefined;
}

const firstLineOf = (out: string): string | undefined => out.trim().split("\n")[0] || undefined;
const stripFrom =
  (pattern: RegExp) =>
  (out: string): string | undefined =>
    firstLineOf(out)?.replace(pattern, "");

/** How to ask each tool for its version, whatever shape its `--version` has. */
const PROBES: Partial<Record<ToolName, Probe>> = {
  gitleaks: { args: ["version"], parse: firstLineOf },
  bandit: { args: ["--version"], parse: stripFrom(/^bandit\s+/i) },
  "osv-scanner": { args: ["--version"], parse: stripFrom(/^osv-scanner version:\s*/i) },
  // its first line is a banner; the number is on the «version:» line
  shellcheck: { args: ["--version"], parse: (out) => /version:\s*(\S+)/i.exec(out)?.[1] },
  // the banner has colour codes around the number: the first x.y(.z) after «version»
  testssl: {
    args: ["--version"],
    parse: (out) =>
      /(\d+\.\d+(?:\.\d+)?)/.exec(out.slice(Math.max(out.search(/version/i), 0)))?.[1],
  },
  trivy: { args: ["--version"], parse: stripFrom(/^Version:\s*/i) },
  syft: { args: ["--version"], parse: stripFrom(/^syft\s+/i) },
  reuse: { args: ["--version"], parse: stripFrom(/^reuse,\s*version\s+/i) },
  schemathesis: { args: ["--version"], parse: stripFrom(/^\S+,\s*version\s+/i) },
};
const DEFAULT_PROBE: Probe = { args: ["--version"], parse: firstLineOf };

/** ZAP's Java machine takes seconds to start: its version is in the name of its jar. */
function zapVersion(bin: string): string | undefined {
  try {
    const jar = readdirSync(dirname(bin)).find((f) => /^zap-\d[\w.-]*\.jar$/.test(f));
    return jar?.replace(/^zap-/, "").replace(/\.jar$/, "");
  } catch {
    return undefined;
  }
}

export function securityToolVersion(tool: ToolName, bin: string): string | undefined {
  if (tool === "zaproxy") return zapVersion(bin);
  const probe = PROBES[tool] ?? DEFAULT_PROBE;
  const r = runBounded(bin, probe.args, { timeoutMs: 20_000, maxOutputBytes: 1024 * 1024 });
  return r.error === undefined && r.status === 0 ? probe.parse(r.stdout) : undefined;
}

/**
 * The same, without waiting for each tool in turn: several are Python and slow to start. Used only
 * by the doctor, so a `--version` call gets a much tighter cap than the 20 s of the synchronous version
 * above (used by the security scan itself): a probe that has not answered in 1.5 s is not going to.
 */
async function securityToolVersionAsync(tool: ToolName, bin: string): Promise<string | undefined> {
  if (tool === "zaproxy") return zapVersion(bin);
  const probe = PROBES[tool] ?? DEFAULT_PROBE;
  const r = await runBoundedAsync(bin, probe.args, { timeoutMs: 1_500, maxOutputBytes: 1024 * 1024 });
  return r.error === undefined && r.status === 0 ? probe.parse(r.stdout) : undefined;
}

export interface ToolStatus extends SecurityTool {
  /** What the tool is for, translated. */
  uso: string;
  instalada: boolean;
  version?: string;
  etiqueta: string;
  detalle: string;
}

/** Every security tool with whether it is installed, its version and whether it is required. */
export async function securityToolStatus(): Promise<ToolStatus[]> {
  return Promise.all(
    SECURITY_TOOLS.map(async (tool) => {
      const bin = toolPath(tool.tool);
      const version = bin ? await securityToolVersionAsync(tool.tool, bin) : undefined;
      const etiqueta = `${t(`security.required.${tool.obligatoria.replaceAll("-", "_")}`)}${tool.auditaSkills ? t("security.skills_audit") : ""}`;
      const uso = t(`security.use.${tool.tool.replaceAll("-", "_")}`);
      return {
        ...tool,
        uso,
        instalada: bin !== null,
        ...(version ? { version } : {}),
        etiqueta,
        detalle: bin
          ? t("security.tool_installed", { version: version ?? t("security.version_unknown"), use: uso, label: etiqueta })
          : t("security.tool_missing", { hint: INSTALL_HINT[tool.tool], use: uso, label: etiqueta }),
      };
    }),
  );
}
