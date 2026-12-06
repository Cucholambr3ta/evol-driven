import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, normalize } from "node:path";
import { t } from "../i18n.ts";
import { toolPath } from "../tools.ts";
import type { RunResult, SecFinding, Severity } from "./model.ts";
import { done, exec, failedRun, firstLine, json, missingRun, notApplicable } from "./runners.ts";
import type { Spec } from "./runners.ts";
import { securityToolVersion } from "./tools.ts";

/**
 * The areas that send traffic to a running service (`api` and `tls`). They only reach a target the
 * project declares as its own (`security.objetivos` in evol.config.json), and `evol security scan`
 * asks a person to confirm in a terminal before running them. Everything they do is passive or
 * read-only unless the target says writes are fine.
 */
export interface Target {
  nombre: string;
  url: string;
  openapi?: string | undefined;
  escritura?: boolean | undefined;
}

const LOCAL =
  /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.(local|localhost|test|internal|lan))$/i;

/** True when the host is on this machine or a private network: not somebody else's server. */
export const isLocalHost = (host: string): boolean => LOCAL.test(host);

const spec = (tool: Spec["tool"], area: Spec["area"], targets: Target[]): Spec => ({
  tool,
  area,
  obligatoria: false,
  red: targets.some((target) => !isLocalHost(new URL(target.url).hostname)),
});

const ST_CODES = new Set(["ST101", "ST102", "ST103", "ST104", "ST201", "ST204"]);
const stLabel = (code: string): string => (ST_CODES.has(code) ? t(`security.st.${code.slice(2)}`) : t("security.st.unknown", { code }));

/** Where an OpenAPI path may point: inside the project, never absolute or going up. */
function schemaPath(root: string, relative: string): string | null {
  const clean = normalize(relative);
  if (isAbsolute(clean) || clean.startsWith("..")) return null;
  const file = join(root, clean);
  return existsSync(file) ? file : null;
}

const decodeXml = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** schemathesis against the declared OpenAPI document and URL: reads only, unless `escritura`. */
export function runSchemathesis(root: string, targets: Target[]): RunResult {
  const s = spec("schemathesis", "api", targets);
  const withApi = targets.filter((target) => target.openapi);
  if (withApi.length === 0) return notApplicable(s, t("security.na.no_openapi"));
  const bin = toolPath("schemathesis");
  if (!bin) return missingRun(s);
  const version = securityToolVersion("schemathesis", bin);
  const findings: SecFinding[] = [];
  const problems: string[] = [];
  const work = mkdtempSync(join(tmpdir(), "evol-st-"));
  try {
    for (const target of withApi) {
      const schema = schemaPath(root, target.openapi ?? "");
      if (!schema) {
        problems.push(t("security.active.no_schema", { name: target.nombre, path: target.openapi ?? "" }));
        continue;
      }
      const report = join(work, `${target.nombre.replace(/\W/g, "_")}.xml`);
      const r = exec(
        bin,
        [
          "run",
          schema,
          "--url",
          target.url,
          "--max-examples",
          "25",
          "--workers",
          "1",
          "--no-color",
          ...(target.escritura ? [] : ["--include-method-regex", "^(GET|HEAD)$"]),
          "--report",
          "junit",
          "--report-junit-path",
          report,
        ],
        { cwd: work, timeoutMs: 900_000, maxOutputBytes: 64 * 1024 * 1024 },
      );
      if (r.error || !existsSync(report) || (r.status !== 0 && r.status !== 1)) {
        problems.push(
          t("security.active.no_report", {
            name: target.nombre,
            detail: r.error ?? t("security.run.no_report_code", { code: String(r.status), line: firstLine(r.stderr || r.stdout) }),
          }),
        );
        continue;
      }
      const xml = readFileSync(report, "utf8");
      for (const m of xml.matchAll(
        /<testcase name="([^"]*)"[^>]*>\s*<failure[^>]*message="([^"]*)"/g,
      )) {
        const operation = decodeXml(m[1] ?? "");
        for (const code of decodeXml(m[2] ?? "")
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean))
          findings.push({
            herramienta: "schemathesis",
            area: "api",
            regla: code,
            severidad: code === "ST101" ? "HIGH" : "MEDIUM",
            archivo: target.openapi ?? "",
            mensaje:
              `${target.nombre} ${operation}: ${stLabel(code)}`.slice(0, 200),
          });
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  if (problems.length > 0)
    return { ...failedRun(s, problems.slice(0, 3).join("; "), version), findings };
  return done(s, findings, version);
}

const ZAP_RISK: Record<string, Severity | null> = {
  "3": "HIGH",
  "2": "MEDIUM",
  "1": "LOW",
  "0": null,
};

interface ZapReport {
  site?: { alerts?: { pluginid?: string; alert?: string; name?: string; riskcode?: string }[] }[];
}

/**
 * ZAP in passive mode over a short spider: it reads what the service answers and reports missing
 * headers, cookies without flags and the like. No active scan is ever started. It runs headless
 * through `zap.sh` (`-cmd`), offline (`-silent`), with its own home folder and a capped memory.
 */
export function runZapPassive(_root: string, targets: Target[]): RunResult {
  const s = spec("zaproxy", "api", targets);
  if (targets.length === 0) return notApplicable(s, t("security.na.no_targets"));
  const bin = toolPath("zaproxy");
  if (!bin) return missingRun(s);
  const version = securityToolVersion("zaproxy", bin);
  const findings: SecFinding[] = [];
  const problems: string[] = [];
  for (const target of targets) {
    const work = mkdtempSync(join(tmpdir(), "evol-zap-"));
    try {
      const origin = new URL(target.url).origin;
      const plan = join(work, "plan.yaml");
      writeFileSync(
        plan,
        [
          "env:",
          "  contexts:",
          "    - name: objetivo",
          `      urls: [${JSON.stringify(origin)}]`,
          `      includePaths: [${JSON.stringify(`${origin}.*`)}]`,
          "  parameters:",
          "    failOnError: false",
          "    progressToStdout: false",
          "jobs:",
          "  - type: passiveScan-config",
          "    parameters:",
          "      scanOnlyInScope: true",
          "  - type: spider",
          "    parameters:",
          "      maxDuration: 1",
          "      maxDepth: 3",
          "  - type: passiveScan-wait",
          "    parameters:",
          "      maxDuration: 2",
          "  - type: report",
          "    parameters:",
          "      template: traditional-json",
          `      reportDir: ${JSON.stringify(work)}`,
          "      reportFile: zap",
          "",
        ].join("\n"),
      );
      // the minimal environment has no DISPLAY: ZAP runs headless
      // ZAP opens a local proxy even headless, on 8080 unless told otherwise: a busy port is a failure
      // that has nothing to do with the target, so it gets a port of its own
      const port = String(20_000 + Math.floor(Math.random() * 40_000));
      const r = exec(
        bin,
        ["-Xmx1g", "-cmd", "-silent", "-dir", join(work, "home"), "-port", port, "-autorun", plan],
        { cwd: dirname(bin), timeoutMs: 900_000, maxOutputBytes: 64 * 1024 * 1024 },
      );
      const report = join(work, "zap.json");
      const parsed = existsSync(report) ? json<ZapReport>(readFileSync(report, "utf8")) : null;
      // exit 2 only means the plan had warnings (a 404 at the root, for instance)
      if (r.error || parsed === null || (r.status !== 0 && r.status !== 2)) {
        // what ZAP itself says went wrong (its own error lines, not the target's responses)
        const why = `${r.stdout}\n${r.stderr}`
          .split("\n")
          .filter((l) => /\b(ERROR|FATAL|SEVERE)\b|Exception|Address already in use/.test(l))
          .slice(-3)
          .join(" | ")
          .slice(0, 300);
        problems.push(
          t("security.active.no_report", {
            name: target.nombre,
            detail: r.error ?? `${t("security.run.no_report_code", { code: String(r.status), line: "" }).replace(/: $/, "")}${why ? `: ${why}` : ""}`,
          }),
        );
        continue;
      }
      for (const site of parsed.site ?? [])
        for (const a of site.alerts ?? []) {
          const severidad = ZAP_RISK[a.riskcode ?? ""];
          if (!severidad) continue;
          findings.push({
            herramienta: "zaproxy",
            area: "api",
            regla: a.pluginid ?? "desconocida",
            severidad,
            archivo: target.nombre,
            mensaje: (a.alert ?? a.name ?? t("security.zap.alert")).slice(0, 200),
          });
        }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  if (problems.length > 0)
    return { ...failedRun(s, problems.slice(0, 3).join("; "), version), findings };
  return done(s, findings, version);
}

const TESTSSL_SEVERITY: Record<string, Severity> = {
  CRITICAL: "CRITICAL",
  HIGH: "HIGH",
  MEDIUM: "MEDIUM",
  LOW: "LOW",
  WARN: "LOW",
};

/** testssl.sh over the HTTPS targets: protocols, ciphers, certificate and known TLS flaws. */
export function runTestssl(_root: string, targets: Target[]): RunResult {
  const s = spec("testssl", "tls", targets);
  const secure = targets.filter((target) => new URL(target.url).protocol === "https:");
  if (secure.length === 0) return notApplicable(s, t("security.na.no_https"));
  const bin = toolPath("testssl");
  if (!bin) return missingRun(s);
  const version = securityToolVersion("testssl", bin);
  const findings: SecFinding[] = [];
  const problems: string[] = [];
  const work = mkdtempSync(join(tmpdir(), "evol-tls-"));
  try {
    for (const target of secure) {
      const u = new URL(target.url);
      const out = join(work, `${target.nombre.replace(/\W/g, "_")}.json`);
      const r = exec(
        bin,
        [
          "--jsonfile",
          out,
          "--quiet",
          "--color",
          "0",
          "--warnings",
          "off",
          "--severity",
          "LOW",
          `${u.hostname}:${u.port || "443"}`,
        ],
        { cwd: work, timeoutMs: 900_000, maxOutputBytes: 64 * 1024 * 1024 },
      );
      const rows = existsSync(out)
        ? json<{ id?: string; severity?: string; finding?: string }[]>(readFileSync(out, "utf8"))
        : null;
      if (r.error || rows === null) {
        problems.push(
          t("security.active.no_report", {
            name: target.nombre,
            detail: r.error ?? t("security.run.no_report_code", { code: String(r.status), line: firstLine(r.stderr || r.stdout) }),
          }),
        );
        continue;
      }
      // one row per cipher would bury the rest: they are counted together, by severity
      const weak = new Map<Severity, number>();
      for (const row of rows) {
        const severidad = TESTSSL_SEVERITY[(row.severity ?? "").toUpperCase()];
        const id = row.id ?? "desconocida";
        // derived or about testssl itself, not a finding about the service
        if (!severidad || id === "overall_grade" || id === "engine_problem") continue;
        if (id.startsWith("cipher-")) {
          weak.set(severidad, (weak.get(severidad) ?? 0) + 1);
          continue;
        }
        findings.push({
          herramienta: "testssl",
          area: "tls",
          regla: id,
          severidad,
          archivo: target.nombre,
          mensaje: `${id}: ${(row.finding ?? "").replace(/\s+/g, " ")}`.slice(0, 200),
        });
      }
      for (const [severidad, n] of weak)
        findings.push({
          herramienta: "testssl",
          area: "tls",
          regla: "cipher-suites",
          severidad,
          archivo: target.nombre,
          mensaje: t("security.tls.ciphers", { count: n, severity: severidad }),
        });
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  if (problems.length > 0)
    return { ...failedRun(s, problems.slice(0, 3).join("; "), version), findings };
  return done(s, findings, version);
}
