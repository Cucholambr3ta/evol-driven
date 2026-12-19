import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { t } from "../i18n.ts";
import { MAX_GENERATED_BYTES, safeProjectPath } from "../files.ts";
import { missingMessage, toolPath } from "../tools.ts";
import type { RunResult, SecFinding, Severity } from "./model.ts";
import { done, exec, failedRun, firstLine, json, missingRun, noReport, notApplicable, rel } from "./runners.ts";
import type { Spec } from "./runners.ts";
import { securityToolVersion } from "./tools.ts";

/* The areas that only read files: containers and infrastructure as code, and licences. */

const TRIVY: Spec = { tool: "trivy", area: "contenedores", obligatoria: false, red: false };
const CHECKOV: Spec = { tool: "checkov", area: "contenedores", obligatoria: false, red: false };
const SYFT: Spec = { tool: "syft", area: "licencias", obligatoria: false, red: false };
const REUSE: Spec = { tool: "reuse", area: "licencias", obligatoria: false, red: false };

const SKIP_DIRS = "node_modules,dist,build,coverage,.git,.evol,.venv,venv,target";

const IAC_FILE = /(^|\/)(Dockerfile[\w.-]*|[\w.-]*\.dockerfile|[\w.-]*\.tf|[\w.-]*\.tfvars)$/i;
const MANIFEST = /^(apiVersion|AWSTemplateFormatVersion):/m;

/** Dockerfiles, Terraform, and the YAML that is Kubernetes or CloudFormation (it has to be read to know). */
function iacFiles(root: string, files: string[]): string[] {
  return files.filter((f) => {
    if (IAC_FILE.test(f)) return true;
    if (!/\.(ya?ml|json)$/i.test(f)) return false;
    try {
      return (
        statSync(join(root, f)).size < 1_000_000 &&
        MANIFEST.test(readFileSync(join(root, f), "utf8"))
      );
    } catch {
      return false;
    }
  });
}

const TRIVY_SEVERITY: Record<string, Severity> = {
  CRITICAL: "CRITICAL",
  HIGH: "HIGH",
  MEDIUM: "MEDIUM",
  LOW: "LOW",
};

interface TrivyOutput {
  Results?: {
    Target?: string;
    Misconfigurations?: {
      ID?: string;
      Title?: string;
      Severity?: string;
      Status?: string;
      CauseMetadata?: { StartLine?: number };
    }[];
  }[];
}

/**
 * trivy over Dockerfiles, Terraform and Kubernetes manifests. It reads its checks from its own
 * package (no update from the network), and the project's `.trivyignore` does not count: what is
 * ignored goes in `.evol/security-ignore.json`.
 */
export function runTrivy(root: string, files: string[]): RunResult {
  if (iacFiles(root, files).length === 0)
    return notApplicable(TRIVY, t("security.na.no_iac"));
  const bin = toolPath("trivy");
  if (!bin) return missingRun(TRIVY);
  const version = securityToolVersion("trivy", bin);
  const work = mkdtempSync(join(tmpdir(), "evol-trivy-"));
  try {
    const noIgnores = join(work, "sin-ignorados");
    writeFileSync(noIgnores, "");
    const r = exec(
      bin,
      [
        "config",
        "--format",
        "json",
        "--quiet",
        "--skip-check-update",
        "--skip-dirs",
        SKIP_DIRS,
        "--ignorefile",
        noIgnores,
        root,
      ],
      { cwd: work, timeoutMs: 300_000, maxOutputBytes: 128 * 1024 * 1024 },
    );
    if (r.error) return failedRun(TRIVY, r.error, version);
    const parsed = r.status === 0 ? json<TrivyOutput>(r.stdout) : null;
    if (parsed === null)
      return failedRun(TRIVY, noReport(r), version);
    const findings: SecFinding[] = [];
    for (const result of parsed.Results ?? [])
      for (const m of result.Misconfigurations ?? []) {
        if (m.Status !== "FAIL") continue;
        findings.push({
          herramienta: "trivy",
          area: "contenedores",
          regla: m.ID ?? "desconocida",
          severidad: TRIVY_SEVERITY[(m.Severity ?? "").toUpperCase()] ?? "LOW",
          archivo: rel(root, result.Target ?? ""),
          ...(m.CauseMetadata?.StartLine ? { linea: m.CauseMetadata.StartLine } : {}),
          mensaje: (m.Title ?? m.ID ?? t("security.trivy.insecure")).slice(0, 200),
        });
      }
    return done(TRIVY, findings, version);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

interface CheckovCheck {
  check_id?: string;
  check_name?: string;
  file_path?: string;
  file_line_range?: number[];
  severity?: string | null;
}
interface CheckovOutput {
  check_type?: string;
  results?: { failed_checks?: CheckovCheck[] };
}

const CHECKOV_FRAMEWORKS: { name: string; test: (f: string) => boolean }[] = [
  { name: "github_actions", test: (f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) },
  { name: "gitlab_ci", test: (f) => /(^|\/)\.gitlab-ci\.ya?ml$/.test(f) },
];

/**
 * checkov for what trivy does not read: CI pipelines. It has no severity without a paid key, so
 * its findings are MEDIUM. It never downloads policies and sends nothing.
 */
export function runCheckov(root: string, files: string[]): RunResult {
  const frameworks = CHECKOV_FRAMEWORKS.filter((fw) => files.some(fw.test)).map((fw) => fw.name);
  if (frameworks.length === 0) return notApplicable(CHECKOV, t("security.na.no_ci"));
  const bin = toolPath("checkov");
  if (!bin) return missingRun(CHECKOV);
  const version = securityToolVersion("checkov", bin);
  const r = exec(
    bin,
    [
      "-d",
      root,
      "--framework",
      frameworks.join(","),
      "--output",
      "json",
      "--quiet",
      "--compact",
      "--skip-download",
      "--skip-path",
      "node_modules",
    ],
    {
      cwd: root,
      timeoutMs: 300_000,
      maxOutputBytes: 128 * 1024 * 1024,
      env: { BC_SKIP_MAPPING: "TRUE", CKV_IGNORED_DIRECTORIES: SKIP_DIRS },
    },
  );
  if (r.error) return failedRun(CHECKOV, r.error, version);
  const raw =
    r.status === 0 || r.status === 1 ? json<CheckovOutput | CheckovOutput[]>(r.stdout) : null;
  if (raw === null)
    return failedRun(CHECKOV, noReport(r), version);
  const findings: SecFinding[] = [];
  for (const out of Array.isArray(raw) ? raw : [raw])
    for (const c of out.results?.failed_checks ?? [])
      findings.push({
        herramienta: "checkov",
        area: "contenedores",
        regla: c.check_id ?? "desconocida",
        severidad: TRIVY_SEVERITY[(c.severity ?? "").toUpperCase()] ?? "MEDIUM",
        archivo: rel(root, (c.file_path ?? "").replace(/^\//, "")),
        ...(c.file_line_range?.[0] ? { linea: c.file_line_range[0] } : {}),
        mensaje: (c.check_name ?? c.check_id ?? t("security.checkov.policy")).slice(0, 200),
      });
  return done(CHECKOV, findings, version);
}

export const SBOM_FILE = "sbom.cdx.json";

const COPYLEFT = /^(AGPL|SSPL|GPL)-/i;

interface CycloneDx {
  components?: {
    name?: string;
    version?: string;
    licenses?: { license?: { id?: string }; expression?: string }[];
  }[];
}

/**
 * syft writes the software bill of materials as evidence (CycloneDX, in `.evol/qa/security/`) and
 * the scan flags the dependencies under a strong copyleft licence: not a vulnerability, a decision
 * the person should take knowingly.
 */
export function runSyft(root: string, files: string[]): RunResult {
  const lock =
    /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|uv\.lock|poetry\.lock|Pipfile\.lock|requirements[\w.-]*\.txt|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock)$/;
  if (!files.some((f) => lock.test(f))) return notApplicable(SYFT, t("security.na.no_locks"));
  const bin = toolPath("syft");
  if (!bin) return missingRun(SYFT);
  const version = securityToolVersion("syft", bin);
  // syft writes the file itself: the path is checked first and the size afterwards
  const file = safeProjectPath(root, `.evol/qa/security/${SBOM_FILE}`);
  mkdirSync(dirname(file), { recursive: true });
  safeProjectPath(root, `.evol/qa/security/${SBOM_FILE}`);
  const r = exec(
    bin,
    [`dir:${root}`, "-o", `cyclonedx-json=${file}`, "-q", "--exclude", "./.evol/**"],
    {
      cwd: root,
      timeoutMs: 300_000,
      env: { SYFT_CHECK_FOR_APP_UPDATE: "false" },
    },
  );
  if (r.error || r.status !== 0 || !existsSync(file))
    return failedRun(
      SYFT,
      r.error ?? t("security.syft.no_sbom", { code: String(r.status), line: firstLine(r.stderr) }),
      version,
    );
  if (statSync(file).size > MAX_GENERATED_BYTES) {
    rmSync(file, { force: true });
    return failedRun(SYFT, t("files.too_big", { path: `.evol/qa/security/${SBOM_FILE}`, size: String(MAX_GENERATED_BYTES + 1), max: String(MAX_GENERATED_BYTES) }), version);
  }
  const sbom = json<CycloneDx>(readFileSync(file, "utf8"));
  if (sbom === null) return failedRun(SYFT, t("security.syft.sbom_unreadable"), version);
  const findings: SecFinding[] = [];
  for (const c of sbom.components ?? []) {
    const ids = (c.licenses ?? []).map((l) => l.license?.id ?? l.expression ?? "");
    const strong = ids.find((id) => COPYLEFT.test(id));
    if (strong)
      findings.push({
        herramienta: "syft",
        area: "licencias",
        regla: `copyleft-${strong}`,
        severidad: "MEDIUM",
        archivo: SBOM_FILE,
        mensaje: t("security.syft.uses", { name: c.name ?? "?", version: c.version ?? "?", license: strong }).slice(0, 200),
      });
  }
  return done(
    SYFT,
    findings,
    version,
    t("security.syft.components", { count: sbom.components?.length ?? 0, file: SBOM_FILE }),
  );
}

interface ReuseLint {
  non_compliant?: Record<string, unknown[]>;
}

const REUSE_KEYS = ["missing_copyright_info", "missing_licensing_info", "bad_licenses", "missing_licenses", "deprecated_licenses", "read_errors"];

/** REUSE compliance of the project's own code, only for a project that already follows REUSE. */
export function runReuse(root: string, files: string[]): RunResult {
  const follows =
    existsSync(join(root, ".reuse")) ||
    files.some((f) => f.startsWith("LICENSES/")) ||
    existsSync(join(root, "REUSE.toml"));
  if (!follows)
    return notApplicable(REUSE, t("security.na.no_reuse"));
  const bin = toolPath("reuse");
  if (!bin) return missingRun(REUSE);
  const version = securityToolVersion("reuse", bin);
  const r = exec(bin, ["--root", root, "lint", "--json"], {
    cwd: root,
    timeoutMs: 300_000,
    maxOutputBytes: 128 * 1024 * 1024,
  });
  if (r.error) return failedRun(REUSE, r.error, version);
  const parsed = r.status === 0 || r.status === 1 ? json<ReuseLint>(r.stdout) : null;
  if (parsed === null) {
    // reuse prints deprecation warnings first: the error is the last line
    const lines = r.stderr.trim().split("\n");
    return failedRun(
      REUSE,
      `no devolvió un informe legible (código ${r.status}): ${(lines[lines.length - 1] ?? "").slice(0, 160)}`,
      version,
    );
  }
  const findings: SecFinding[] = [];
  // in the order of the table, not the tool's: the report must not change between runs
  for (const key of REUSE_KEYS) {
    const list = parsed.non_compliant?.[key];
    if (!Array.isArray(list) || list.length === 0) continue;
    findings.push({
      herramienta: "reuse",
      area: "licencias",
      regla: key,
      severidad: "MEDIUM",
      archivo: ".",
      mensaje: t(`security.reuse.${key}`, { count: list.length }),
    });
  }
  return done(REUSE, findings, version);
}
