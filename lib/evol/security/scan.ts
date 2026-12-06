import { lstatSync } from "node:fs";
import { leerDocumento } from "../docs/read.ts";
import { UserError } from "../errors.ts";
import { writeGeneratedFile } from "../files.ts";
import { t } from "../i18n.ts";
import { evolPath } from "../paths.ts";
import { isIgnored, reviewIgnores } from "./ignore.ts";
import type { IgnoreEntry } from "./ignore.ts";
import { ACTIVE_AREAS, AREAS, DEFAULT_AREAS, SEVERITIES, location, rank } from "./model.ts";
import type { Area, RunResult, SecFinding, Severity, ToolOutcome } from "./model.ts";
import { runSchemathesis, runTestssl, runZapPassive } from "./runners-active.ts";
import type { Target } from "./runners-active.ts";
import { runCheckov, runReuse, runSyft, runTrivy } from "./runners-infra.ts";
import {
  projectFiles,
  runBandit,
  runGitleaks,
  runGuarddog,
  runOsvScanner,
  runSemgrep,
  runShellcheck,
} from "./runners.ts";

export interface IgnoredFinding extends SecFinding {
  ignorado: Pick<IgnoreEntry, "motivo" | "responsable" | "caduca">;
}

export interface ScanResult {
  fecha: string;
  areas: Area[];
  herramientas: ToolOutcome[];
  /** Findings still open (not ignored), most severe first. */
  abiertos: SecFinding[];
  ignorados: IgnoredFinding[];
  /** Rejected or expired ignores, and anything else worth telling the person. */
  avisos: string[];
}

const RUNNERS: Record<Area, ((root: string, files: string[]) => RunResult)[]> = {
  secretos: [(root) => runGitleaks(root)],
  codigo: [(root) => runSemgrep(root), runBandit, runShellcheck],
  dependencias: [runOsvScanner, runGuarddog],
  contenedores: [runTrivy, runCheckov],
  licencias: [runSyft, runReuse],
  api: [],
  tls: [],
};

/** The areas that send traffic: they get the targets the project declared, never anything else. */
const ACTIVE_RUNNERS: Partial<Record<Area, ((root: string, targets: Target[]) => RunResult)[]>> = {
  api: [runSchemathesis, runZapPassive],
  tls: [runTestssl],
};

export interface ScanOptions {
  /** The targets the project declares as its own (`security.objetivos`). */
  objetivos?: Target[];
  /** A person confirmed the active areas in a terminal. Without it they do not run. */
  confirmadas?: boolean;
}

const notRun = (tool: string, area: Area, detalle: string): RunResult => ({
  outcome: {
    herramienta: tool,
    area,
    estado: "no-aplica",
    obligatoria: false,
    red: false,
    detalle,
  },
  findings: [],
});

export function scan(
  root: string,
  areas: readonly Area[] = DEFAULT_AREAS,
  now = new Date(),
  options: ScanOptions = {},
): ScanResult {
  const chosen = AREAS.filter((a) => areas.includes(a));
  const files = projectFiles(root);
  const runs = chosen.flatMap((area) => {
    if (!ACTIVE_AREAS.includes(area)) return RUNNERS[area].map((run) => run(root, files));
    // an area that sends traffic never runs on its own: declared targets and a person's yes
    if (options.confirmadas !== true)
      return [
        notRun(area, area, t("security.scan.not_confirmed")),
      ];
    const targets = options.objetivos ?? [];
    if (targets.length === 0)
      return [
        notRun(area, area, t("security.scan.no_targets")),
      ];
    return (ACTIVE_RUNNERS[area] ?? []).map((run) => run(root, targets));
  });
  const review = reviewIgnores(root, now);

  const abiertos: SecFinding[] = [];
  const ignorados: IgnoredFinding[] = [];
  for (const finding of runs.flatMap((r) => r.findings)) {
    const entry = isIgnored(finding, review.vigentes);
    if (entry)
      ignorados.push({
        ...finding,
        ignorado: { motivo: entry.motivo, responsable: entry.responsable, caduca: entry.caduca },
      });
    else abiertos.push(finding);
  }
  const bySeverity = (a: SecFinding, b: SecFinding): number =>
    rank(b.severidad) - rank(a.severidad) || location(a).localeCompare(location(b));
  abiertos.sort(bySeverity);

  return {
    fecha: now.toISOString(),
    areas: chosen,
    herramientas: runs.map((r) => r.outcome),
    abiertos,
    ignorados,
    avisos: review.problemas,
  };
}

export function count(findings: SecFinding[]): Record<Severity, number> {
  const out: Record<Severity, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  for (const f of findings) out[f.severidad]++;
  return out;
}

/** Why a CI run would fail: an open CRITICAL or HIGH, or a required tool that did not run. */
export function blockers(result: ScanResult): string[] {
  const reasons: string[] = [];
  const n = count(result.abiertos);
  if (n.CRITICAL > 0) reasons.push(t("security.scan.blocker_critical", { count: n.CRITICAL }));
  if (n.HIGH > 0) reasons.push(t("security.scan.blocker_high", { count: n.HIGH }));
  for (const tool of result.herramientas) {
    if (!tool.obligatoria) continue;
    if (tool.estado === "falta") reasons.push(t("security.scan.blocker_missing", { tool: tool.herramienta }));
    if (tool.estado === "fallo")
      reasons.push(
        t("security.scan.blocker_failed", {
          tool: tool.herramienta,
          detail: tool.detalle ? t("security.scan.blocker_failed_detail", { detail: tool.detalle }) : "",
        }),
      );
  }
  return reasons;
}

/* ---------------------------------- persistence ---------------------------------- */

const START = "<!-- evol:security-scan:inicio -->";
const END = "<!-- evol:security-scan:fin -->";
const LISTED = 50;

export function securityDir(root: string): string {
  return evolPath(root, "qa", "security");
}

export function qaReportPath(root: string): string {
  return evolPath(root, "qa", "QA_REPORT.md");
}

/**
 * The section of QA_REPORT.md that the scan owns. Only a CRITICAL carries the `- [ ] CRITICAL:`
 * checkbox that SecDD looks for; the rest are plain bullets so they never block by accident.
 */
export function reportSection(result: ScanResult): string {
  const n = count(result.abiertos);
  const lines = [
    START,
    `## ${t("security.report.title")}`,
    "",
    t("security.report.generated", { date: result.fecha }),
    "",
    t("security.report.counts", { counts: SEVERITIES.map((s) => `${n[s]} ${s}`).join(", "), ignored: result.ignorados.length }),
    "",
  ];
  const critical = result.abiertos.filter((f) => f.severidad === "CRITICAL");
  if (critical.length === 0) lines.push(t("security.report.no_critical"));
  for (const f of critical)
    lines.push(t("security.report.critical_item", { tool: f.herramienta, rule: f.regla, where: location(f) }));
  const others = result.abiertos.filter((f) => f.severidad !== "CRITICAL");
  if (others.length > 0) lines.push("", t("security.report.others"), "");
  for (const f of others.slice(0, LISTED))
    lines.push(t("security.report.other_item", { severity: f.severidad, tool: f.herramienta, rule: f.regla, where: location(f) }));
  if (others.length > LISTED)
    lines.push(t("security.report.more", { count: others.length - LISTED }));
  const gaps = result.herramientas.filter((tool) => tool.estado === "falta" || tool.estado === "fallo");
  if (gaps.length > 0) {
    lines.push("", t("security.report.gaps"), "");
    for (const tool of gaps) lines.push(`- ${tool.herramienta} (${tool.estado})${tool.detalle ? `: ${tool.detalle}` : ""}`);
  }
  lines.push(END);
  return lines.join("\n");
}

/** Replaces the scan's section of QA_REPORT.md (creating the file or the section when needed). */
function present(file: string): boolean {
  try {
    lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

export function writeQaReport(root: string, result: ScanResult): string {
  const file = qaReportPath(root);
  const section = reportSection(result);
  let text = `# ${t("security.report.qa_title")}\n`;
  if (present(file)) {
    // read without following a link, and never past the cap: a report that cannot be read is not overwritten
    const read = leerDocumento(file);
    if (read.ok === false) throw new UserError("security.report.unreadable", { reason: read.motivo });
    text = read.texto;
  }
  const from = text.indexOf(START);
  const to = text.indexOf(END);
  text =
    from !== -1 && to > from
      ? `${text.slice(0, from)}${section}${text.slice(to + END.length)}`
      : `${text.replace(/\s*$/, "")}\n\n${section}\n`;
  return writeGeneratedFile(root, ".evol/qa/QA_REPORT.md", text);
}

export function writeResult(root: string, result: ScanResult): string {
  return writeGeneratedFile(root, ".evol/qa/security/ultimo.json", `${JSON.stringify(result, null, 2)}\n`);
}
