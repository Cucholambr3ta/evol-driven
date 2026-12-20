import { chmodSync, existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, stubExt, tempDir, write } from "./evol-e4c-support.ts";
import { loadDisciplines } from "../lib/evol/disciplines.ts";
import type { Discipline } from "../lib/evol/disciplines.ts";
import { reviewIgnores } from "../lib/evol/security/ignore.ts";
import type { Area } from "../lib/evol/security/model.ts";
import { ruleId } from "../lib/evol/security/runners.ts";
import { blockers, scan, writeQaReport, writeResult } from "../lib/evol/security/scan.ts";
import type { ScanResult } from "../lib/evol/security/scan.ts";
import { securityToolStatus } from "../lib/evol/security/tools.ts";
import { toolPath } from "../lib/evol/tools.ts";
import { defaultProviders } from "../lib/evol/providers.ts";
import { verifyDiscipline } from "../lib/evol/verify.ts";

// The external tools are stand-ins (shell scripts), pointed at by `EVOL_DRIVEN_TOOL_<NAME>` (D8); the real ones are never needed.
const REAL_GITLEAKS = toolPath("gitleaks");

const SECRET = "AKIAIOSFODNN7EXAMPLQ";

function stub(name: string, body: string): string {
  const dir = tempDir("evol-sec-tool-");
  const file = join(dir, name + stubExt(".sh"));
  writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  chmodSync(file, 0o755);
  return file;
}

/** A gitleaks stand-in that reports one leak and, like a careless tool, also carries the secret. */
const GITLEAKS_LEAK = `case "$1" in version) echo 8.99.0; exit 0;; esac
SRC=$(printf %s "$2" | tr '\\\\' /); OUT=""
while [ $# -gt 0 ]; do if [ "$1" = "--report-path" ]; then shift; OUT="$1"; fi; shift; done
echo '[{"RuleID":"aws-access-token","File":"'"$SRC"'/scripts/run.sh","StartLine":2,"Secret":"${SECRET}","Match":"KEY=${SECRET}"}]' > "$OUT"
exit 2`;
const GITLEAKS_CLEAN = `case "$1" in version) echo 8.99.0; exit 0;; esac
while [ $# -gt 0 ]; do if [ "$1" = "--report-path" ]; then shift; echo "[]" > "$1"; fi; shift; done
exit 0`;
const BANDIT_CLEAN = `case "$1" in --version) echo "bandit 1.9.4"; exit 0;; esac
echo '{"errors":[],"results":[]}'`;
const SHELLCHECK_CLEAN = `case "$1" in --version) printf 'version: 0.11.0\\n'; exit 0;; esac
echo '[]'`;
const OSV_CLEAN = `case "$1" in --version) echo "osv-scanner version: 2.7.0"; exit 0;; esac
echo '{"results":[]}'`;
const SEMGREP_HIT = `case "$1" in --version) echo 1.99.0; exit 0;; esac
echo '{"results":[{"check_id":"evol.py-shell-true","path":"src/a.py","start":{"line":2},"extra":{"severity":"ERROR","message":"shell=True con ${SECRET}"}},{"check_id":"evol.js-dynamic-require","path":"src/b.js","start":{"line":9},"extra":{"severity":"WARNING"}},{"check_id":"proj.taint-sql","path":"src/c.py","start":{"line":4},"extra":{"severity":"ERROR","metadata":{"evol_severity":"CRITICAL"}}}],"errors":[]}'`;
const SEMGREP_CLEAN = `case "$1" in --version) echo 1.99.0; exit 0;; esac
echo '{"results":[],"errors":[]}'`;
const BANDIT_HIT = `case "$1" in --version) echo "bandit 1.9.4"; exit 0;; esac
echo '{"errors":[],"results":[{"filename":"./src/a.py","line_number":3,"issue_severity":"LOW","test_id":"B105","test_name":"hardcoded_password_string","issue_text":"Possible hardcoded password: '"'"'hunter2hunter2'"'"'","code":"password = hunter2hunter2"}]}'
exit 1`;
const SHELLCHECK_HIT = `case "$1" in --version) printf 'ShellCheck - x\\nversion: 0.11.0\\n'; exit 0;; esac
echo '[{"file":"scripts/run.sh","line":4,"level":"warning","code":2115,"message":"Use rm -rf \${var:?}"}]'
exit 1`;
// MSYS shells print their own idea of $PWD on Windows; there the tool names the file relative to the root, as osv-scanner also may
const WIN = process.platform === "win32";
const OSV_VULN = `case "$1" in --version) echo "osv-scanner version: 2.7.0"; exit 0;; esac
echo '{"results":[{"source":{"path":"${WIN ? "" : `'"$PWD"'/`}package-lock.json"},"packages":[{"package":{"name":"lodash","version":"4.17.15"},"groups":[{"ids":["GHSA-aaaa"],"max_severity":"9.8"},{"ids":["GHSA-bbbb"],"max_severity":"5.3"}],"vulnerabilities":[{"id":"GHSA-aaaa","summary":"Prototype pollution"},{"id":"GHSA-bbbb","summary":"ReDoS"}]}]}]}'
exit 1`;
const OSV_OFFLINE = `case "$1" in --version) echo "osv-scanner version: 2.7.0"; exit 0;; esac
echo "failed to fetch" >&2
exit 127`;
const GUARDDOG_HIT = `case "$1" in --version) echo 3.2.0; exit 0;; esac
echo '[{"dependency":"evil-pkg","version":"1.0.0","result":{"issues":2,"errors":{},"results":{"capability-process-spawn":[{"location":"x.js:1","code":"exec(","message":"m"}],"threat-network-exfiltration":[{"location":"y.js:2","code":"fetch(secret)","message":"m"}],"typosquatting":null}}}]'`;


type ToolEnv = "GITLEAKS" | "SEMGREP" | "BANDIT" | "SHELLCHECK" | "OSV_SCANNER" | "GUARDDOG" | "TRIVY" | "CHECKOV" | "SYFT" | "REUSE";

/** Points every tool at a stand-in (or at nothing, with ""). Keys are the bare tool names. */
function tools(overrides: Partial<Record<ToolEnv, string>>): Record<string, string> {
  const base: Record<ToolEnv, string> = {
    GITLEAKS: stub("gitleaks", GITLEAKS_CLEAN),
    SEMGREP: stub("semgrep", SEMGREP_CLEAN),
    BANDIT: "",
    SHELLCHECK: "",
    OSV_SCANNER: "",
    GUARDDOG: "",
    TRIVY: "",
    CHECKOV: "",
    SYFT: "",
    REUSE: "",
  };
  return Object.fromEntries(Object.entries({ ...base, ...overrides }).map(([k, v]) => [`EVOL_DRIVEN_TOOL_${k}`, v]));
}

/** Runs `fn` with these variables set, and restores the environment afterwards. */
function withEnv<T>(env: Record<string, string>, fn: () => T): T {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function project(files: Record<string, string> = {}): string {
  const root = tempDir("evol-sec-project-");
  write(root, "evol.config.json", "{}");
  for (const [rel, content] of Object.entries(files)) write(root, rel, content);
  return root;
}

const FULL = {
  "scripts/run.sh": "#!/bin/bash\nrm -rf $1/*\n",
  "src/a.py": "print(1)\n",
  "package-lock.json": "{}",
  "package.json": '{"dependencies":{"evil-pkg":"1.0.0"}}',
};

interface Scanned {
  data: ScanResult;
  /** Why a CI run would fail. */
  fails: string[];
}

/** What `evol-driven security scan` does: scan, save the result and, for a full scan, rewrite the QA report section. */
function scanIn(root: string, env: Record<string, string>, areas?: Area[]): Scanned {
  return withEnv(env, () => {
    const data = areas ? scan(root, areas) : scan(root);
    writeResult(root, data);
    if (!areas) writeQaReport(root, data);
    return { data, fails: blockers(data) };
  });
}

const text = (r: Scanned): string => JSON.stringify(r.data);
const state = (r: Scanned, tool: string): string | undefined => r.data.herramientas.find((h) => h.herramienta === tool)?.estado;

describe("security scan", () => {
  describe("un error del motor de semgrep que no nombra ningún archivo", () => {
    const flaky = (fallos: number): { bin: string; runs: () => number } => {
      const dir = tempDir("evol-sec-flaky-");
      const counter = join(dir, "n");
      const bin = stub(
        "semgrep",
        `case "$1" in --version) echo 1.99.0; exit 0;; esac
echo x >> "${counter}"
N=$(wc -l < "${counter}")
if [ "$N" -le ${fallos} ]; then
  printf '{"results":[],"errors":[{"level":"error","message":"Error while matching: boom"}]}'
  exit 2
fi
printf '{"results":[],"errors":[]}'`,
      );
      return { bin, runs: () => (existsSync(counter) ? readFileSync(counter, "utf8").trim().split("\n").length : 0) };
    };

    it("se reintenta una vez, y un segundo resultado limpio cuenta", () => {
      const s = flaky(1);
      const r = scanIn(project({ "src/a.py": "print(1)\n" }), tools({ SEMGREP: s.bin }), ["codigo"]);
      expect(state(r, "semgrep")).toBe("ok");
      expect(s.runs()).toBe(2);
    });

    it("si vuelve a fallar no se reintenta más y el escaneo no da la herramienta por buena", () => {
      const s = flaky(5);
      const r = scanIn(project({ "src/a.py": "print(1)\n" }), tools({ SEMGREP: s.bin }), ["codigo"]);
      expect(state(r, "semgrep")).toBe("fallo");
      expect(s.runs()).toBe(2);
    });
  });

  it("normaliza a un formato común y mapea las severidades de cada herramienta", () => {
    const root = project(FULL);
    const r = scanIn(
      root,
      tools({
        GITLEAKS: stub("gitleaks", GITLEAKS_LEAK),
        SEMGREP: stub("semgrep", SEMGREP_HIT),
        BANDIT: stub("bandit", BANDIT_HIT),
        SHELLCHECK: stub("shellcheck", SHELLCHECK_HIT),
        OSV_SCANNER: stub("osv-scanner", OSV_VULN),
        GUARDDOG: stub("guarddog", GUARDDOG_HIT),
      }),
    );
    const open = r.data.abiertos;
    const by = (tool: string, regla: string) => open.find((f) => f.herramienta === tool && f.regla === regla);
    expect(by("gitleaks", "aws-access-token")).toMatchObject({ area: "secretos", severidad: "CRITICAL", archivo: "scripts/run.sh", linea: 2 });
    expect(by("semgrep", "evol.py-shell-true")?.severidad).toBe("HIGH");
    expect(by("semgrep", "evol.js-dynamic-require")?.severidad).toBe("MEDIUM");
    expect(by("semgrep", "proj.taint-sql")?.severidad).toBe("CRITICAL");
    expect(by("bandit", "B105")).toMatchObject({ severidad: "LOW", archivo: "src/a.py" });
    expect(by("shellcheck", "SC2115")?.severidad).toBe("MEDIUM");
    expect(by("osv-scanner", "GHSA-aaaa")).toMatchObject({ severidad: "CRITICAL", archivo: "package-lock.json" });
    expect(by("osv-scanner", "GHSA-bbbb")?.severidad).toBe("MEDIUM");
    expect(by("guarddog", "threat-network-exfiltration")?.severidad).toBe("HIGH");
    // «capability-*» only says what a package can do: it is not a finding
    expect(open.some((f) => f.regla.startsWith("capability-"))).toBe(false);
    // most severe first
    const order = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
    const ranks = open.map((f) => order.indexOf(f.severidad));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it("nunca incluye el valor de un secreto, ni en la salida ni en lo que guarda", () => {
    const root = project(FULL);
    const r = scanIn(root, tools({ GITLEAKS: stub("gitleaks", GITLEAKS_LEAK), SEMGREP: stub("semgrep", SEMGREP_HIT), BANDIT: stub("bandit", BANDIT_HIT) }));
    const saved = readFileSync(join(root, ".evol/qa/security/ultimo.json"), "utf8");
    const report = readFileSync(join(root, ".evol/qa/QA_REPORT.md"), "utf8");
    for (const out of [text(r), saved, report]) {
      expect(out).not.toContain(SECRET);
      expect(out).not.toContain("hunter2");
    }
  });

  it("guarda el resultado y reescribe solo su sección de QA_REPORT.md, con una línea CRITICAL por hallazgo", () => {
    const root = project({ ...FULL, ".evol/qa/QA_REPORT.md": "# QA de mi proyecto\n\nNotas a mano que se conservan.\n" });
    const env = tools({ GITLEAKS: stub("gitleaks", GITLEAKS_LEAK) });
    scanIn(root, env);
    const first = readFileSync(join(root, ".evol/qa/QA_REPORT.md"), "utf8");
    expect(first).toContain("Notas a mano que se conservan.");
    expect(first).toMatch(/^- \[ \] CRITICAL: gitleaks aws-access-token en scripts\/run\.sh:2$/m);
    expect(existsSync(join(root, ".evol/qa/security/ultimo.json"))).toBe(true);

    // a second scan replaces the section, it does not pile up another one
    scanIn(root, env);
    const second = readFileSync(join(root, ".evol/qa/QA_REPORT.md"), "utf8");
    expect(second.match(/evol:security-scan:inicio/g)).toHaveLength(1);
    expect(second.match(/CRITICAL: gitleaks/g)).toHaveLength(1);

    // once the leak is gone the line is gone, and the notes are still there
    scanIn(root, tools({}));
    const clean = readFileSync(join(root, ".evol/qa/QA_REPORT.md"), "utf8");
    expect(clean).not.toMatch(/\[ \] CRITICAL/);
    expect(clean).toContain("Sin hallazgos críticos abiertos.");
    expect(clean).toContain("Notas a mano que se conservan.");
  });

  it.skipIf(process.platform === "win32")("no sobrescribe un QA_REPORT.md que no puede leer (un enlace simbólico) y lo dice", () => {
    const root = project(FULL);
    const outside = tempDir("evol-sec-outside-");
    write(outside, "real.md", "# fuera\n");
    write(root, ".evol/qa/x", "");
    symlinkSync(join(outside, "real.md"), join(root, ".evol/qa/QA_REPORT.md"));
    expect(() => scanIn(root, tools({}))).toThrow(/No se puede leer el informe de QA/);
    expect(readFileSync(join(outside, "real.md"), "utf8")).toBe("# fuera\n");
  });

  it("solo los CRITICAL llevan la casilla que SecDD busca", () => {
    const root = project(FULL);
    scanIn(root, tools({ SEMGREP: stub("semgrep", SEMGREP_HIT), BANDIT: stub("bandit", BANDIT_HIT) }));
    const report = readFileSync(join(root, ".evol/qa/QA_REPORT.md"), "utf8");
    expect(report.match(/^- \[ \] /gm)).toHaveLength(1); // only proj.taint-sql
    expect(report).toMatch(/^- HIGH: semgrep evol\.py-shell-true en src\/a\.py:2$/m);
  });

  describe("CI (blockers)", () => {
    it("falla si hay un CRITICAL o un HIGH sin ignorar", () => {
      const r = scanIn(project(FULL), tools({ SEMGREP: stub("semgrep", SEMGREP_HIT) }));
      expect(r.fails.join(" ")).toContain("CRITICAL");
      expect(r.fails.join(" ")).toContain("HIGH");
    });

    it("pasa limpio cuando no hay hallazgos y corrieron las herramientas obligatorias", () => {
      expect(scanIn(project({ "src/x.ts": "export {};\n" }), tools({})).fails).toEqual([]);
    });

    it("pasa si solo quedan MEDIUM y LOW", () => {
      const only = `case "$1" in --version) echo 1.99.0; exit 0;; esac
echo '{"results":[{"check_id":"evol.js-dynamic-require","path":"src/b.js","start":{"line":9},"extra":{"severity":"WARNING"}}],"errors":[]}'`;
      const r = scanIn(
        project(FULL),
        tools({ SEMGREP: stub("semgrep", only), BANDIT: stub("bandit", BANDIT_CLEAN), SHELLCHECK: stub("shellcheck", SHELLCHECK_CLEAN), OSV_SCANNER: stub("osv-scanner", OSV_CLEAN) }),
      );
      expect(r.data.abiertos.length).toBeGreaterThan(0);
      expect(r.fails).toEqual([]);
    });

    it("falla si falta una herramienta obligatoria: un escaneo que no corrió no es un visto bueno", () => {
      const r = scanIn(project({ "src/x.ts": "export {};\n" }), tools({ GITLEAKS: "" }));
      expect(r.fails.join(" ")).toContain("falta gitleaks");
    });

    it("falla si bandit falta y hay Python, pero no si no hay Python", () => {
      expect(scanIn(project({ "src/a.py": "print(1)\n" }), tools({})).fails.join(" ")).toContain("falta bandit");
      expect(scanIn(project({ "src/x.ts": "export {};\n" }), tools({})).fails).toEqual([]);
    });

    it("falla si osv-scanner no pudo consultar (sin red), en vez de dar por buenas las dependencias", () => {
      const r = scanIn(project({ "package-lock.json": "{}" }), tools({ OSV_SCANNER: stub("osv-scanner", OSV_OFFLINE) }));
      expect(r.fails.join(" ")).toContain("osv-scanner");
      expect(state(r, "osv-scanner")).toBe("fallo");
    });

    it("guarddog es opcional: si falta solo se avisa", () => {
      const r = scanIn(project({ "package.json": '{"dependencies":{"a":"1.0.0"}}' }), tools({}));
      expect(state(r, "guarddog")).toBe("falta");
      expect(r.fails.join(" ")).not.toContain("guarddog");
    });
  });

  describe("áreas", () => {
    it("limita a un área y no toca el resto de QA_REPORT.md", () => {
      const root = project(FULL);
      const r = scanIn(root, tools({ SEMGREP: stub("semgrep", SEMGREP_HIT) }), ["secretos"]);
      expect(r.data.areas).toEqual(["secretos"]);
      expect(r.data.herramientas.map((h) => h.herramienta)).toEqual(["gitleaks"]);
      expect(existsSync(join(root, ".evol/qa/QA_REPORT.md"))).toBe(false);
    });
  });

  describe("archivo de ignorados", () => {
    const hit = (extra: object) =>
      JSON.stringify({
        ignorados: [
          { herramienta: "gitleaks", regla: "aws-access-token", archivo: "scripts/run.sh", motivo: "clave de ejemplo de la documentación de AWS", responsable: "ana", caduca: "2999-01-01", ...extra },
        ],
      });
    const leak = () =>
      tools({ GITLEAKS: stub("gitleaks", GITLEAKS_LEAK), BANDIT: stub("bandit", BANDIT_CLEAN), SHELLCHECK: stub("shellcheck", SHELLCHECK_CLEAN), OSV_SCANNER: stub("osv-scanner", OSV_CLEAN) });

    it("un ignorado completo y vigente oculta el hallazgo, pero queda registrado con su motivo", () => {
      const r = scanIn(project({ ...FULL, ".evol/security-ignore.json": hit({}) }), leak());
      expect(r.fails).toEqual([]);
      expect(r.data.abiertos).toEqual([]);
      expect(r.data.ignorados[0]?.ignorado).toMatchObject({ responsable: "ana", caduca: "2999-01-01" });
    });

    it("rechaza un ignorado sin motivo, responsable o caducidad: el hallazgo sigue abierto", () => {
      for (const missing of ["motivo", "responsable", "caduca"]) {
        const r = scanIn(project({ ...FULL, ".evol/security-ignore.json": hit({ [missing]: "" }) }), leak());
        expect(r.fails.length, missing).toBeGreaterThan(0);
        expect(r.data.abiertos).toHaveLength(1);
        expect(r.data.avisos.join(" ")).toContain(`falta ${missing}`);
      }
    });

    it("rechaza una fecha que no es AAAA-MM-DD", () => {
      const r = scanIn(project({ ...FULL, ".evol/security-ignore.json": hit({ caduca: "mañana" }) }), leak());
      expect(r.data.abiertos).toHaveLength(1);
      expect(r.data.avisos.join(" ")).toContain("AAAA-MM-DD");
    });

    it("al caducar, el hallazgo vuelve a aparecer", () => {
      const r = scanIn(project({ ...FULL, ".evol/security-ignore.json": hit({ caduca: "2020-01-01" }) }), leak());
      expect(r.fails.length).toBeGreaterThan(0);
      expect(r.data.abiertos).toHaveLength(1);
      expect(r.data.avisos.join(" ")).toContain("caducó el 2020-01-01");
    });

    it("con línea solo cubre esa línea", () => {
      expect(scanIn(project({ ...FULL, ".evol/security-ignore.json": hit({ linea: 99 }) }), leak()).data.abiertos).toHaveLength(1);
      expect(scanIn(project({ ...FULL, ".evol/security-ignore.json": hit({ linea: 2 }) }), leak()).data.abiertos).toHaveLength(0);
    });

    it("un archivo ilegible no ignora nada", () => {
      const r = scanIn(project({ ...FULL, ".evol/security-ignore.json": "{no es json" }), leak());
      expect(r.data.abiertos).toHaveLength(1);
      expect(r.data.avisos.join(" ")).toContain("no es un JSON válido");
    });
  });

  it("ignora node_modules, dist y la carpeta .evol al decidir qué aplica", () => {
    const root = project({ "node_modules/x/a.py": "print(1)\n", "dist/run.sh": "#!/bin/sh\n", ".evol/note.py": "print(1)\n" });
    // no Python or shell outside those folders, so bandit and shellcheck do not apply and do not block
    expect(scanIn(root, tools({})).fails).toEqual([]);
  });

  it("no sigue un enlace simbólico fuera del proyecto al decidir qué aplica", () => {
    const outside = tempDir("evol-sec-outside-");
    write(outside, "a.py", "print(1)\n");
    const root = project({ "src/x.ts": "export {};\n" });
    symlinkSync(outside, join(root, "enlace"));
    expect(scanIn(root, tools({})).fails).toEqual([]);
  });
});

describe("las herramientas de seguridad en el diagnóstico (criterio 93)", () => {
  const status = (env: Record<string, string>) => withEnv({ ...env, EVOL_DRIVEN_TOOL_GUARDDOG: "" }, () => securityToolStatus());

  it("informa de cada una: si está, su versión y si es obligatoria", async () => {
    const all = await status(
      tools({ GITLEAKS: stub("gitleaks", GITLEAKS_CLEAN), SEMGREP: stub("semgrep", SEMGREP_CLEAN), BANDIT: stub("bandit", BANDIT_CLEAN), SHELLCHECK: stub("shellcheck", SHELLCHECK_HIT), OSV_SCANNER: stub("osv-scanner", OSV_CLEAN) }),
    );
    const of = (name: string) => all.find((s) => s.tool === name);
    expect(of("gitleaks")).toMatchObject({ instalada: true, version: "8.99.0", obligatoria: "siempre" });
    expect(of("semgrep")).toMatchObject({ instalada: true, version: "1.99.0", obligatoria: "siempre" });
    expect(of("bandit")).toMatchObject({ instalada: true, version: "1.9.4", obligatoria: "segun-proyecto" });
    expect(of("shellcheck")).toMatchObject({ instalada: true, version: "0.11.0" });
    expect(of("osv-scanner")).toMatchObject({ instalada: true, version: "2.7.0" });
    expect(of("guarddog")).toMatchObject({ instalada: false, obligatoria: "opcional" });
    expect(of("guarddog")?.detalle).toContain("opcional");
  });

  it("una herramienta que falta se informa con dónde conseguirla; no es un fallo", async () => {
    const all = await status(tools({ GITLEAKS: "", SEMGREP: "" }));
    for (const name of ["gitleaks", "semgrep"]) {
      const s = all.find((x) => x.tool === name);
      expect(s?.instalada).toBe(false);
      expect(s?.detalle).toMatch(/no instalada|no está instalada/i);
    }
  });
});

describe("SecDD y el escaneo (criterio 105)", () => {
  const secdd = loadDisciplines().get("SecDD") as Discipline;
  const verify = (root: string, env: Record<string, string>) =>
    withEnv(env, () => verifyDiscipline(secdd, { moduleName: "app", moduleRoot: root, phase: "qa", providers: defaultProviders() }));

  it("no toca ningún archivo: comprobar la fase no puede invalidar su propia aprobación", () => {
    const root = project({ ".evol/qa/QA_REPORT.md": "# QA\n\nSin cambios.\n" });
    const before = readFileSync(join(root, ".evol/qa/QA_REPORT.md"), "utf8");
    expect(verify(root, tools({}))).toEqual([]);
    expect(readFileSync(join(root, ".evol/qa/QA_REPORT.md"), "utf8")).toBe(before);
    expect(existsSync(join(root, ".evol/qa/security"))).toBe(false);
  });

  it("bloquea por un CRITICAL sin ignorar o por una herramienta obligatoria que falta", () => {
    const root = project({ ".evol/qa/QA_REPORT.md": "# QA\n", "scripts/run.sh": "#!/bin/bash\n" });
    expect(verify(root, tools({ GITLEAKS: stub("gitleaks", GITLEAKS_LEAK) })).map((f) => f.mensaje)).toContain("escaneo de seguridad: 1 hallazgo(s) CRITICAL sin ignorar");
    expect(verify(root, tools({ SEMGREP: "" })).map((f) => f.mensaje)).toContain("escaneo de seguridad: falta semgrep, que es obligatoria");
  });
});

describe("reviewIgnores", () => {
  it("compara la caducidad por día: el último día todavía vale", () => {
    const root = project({
      ".evol/security-ignore.json": JSON.stringify({ ignorados: [{ herramienta: "semgrep", regla: "r", archivo: "a.py", motivo: "m", responsable: "r", caduca: "2026-10-23" }] }),
    });
    expect(reviewIgnores(root, new Date("2026-10-23T23:59:00Z")).vigentes).toHaveLength(1);
    expect(reviewIgnores(root, new Date("2026-10-24T00:00:00Z")).vigentes).toHaveLength(0);
  });
});

describe("ruleId", () => {
  it("quita el prefijo de carpeta que semgrep antepone al id de la regla", () => {
    const dir = "/home/u/proj/evol/rules/semgrep";
    expect(ruleId("home.u.proj.evol.rules.semgrep.evol.py-shell-true", "/work", [dir])).toBe("evol.py-shell-true");
    expect(ruleId("evol.py-shell-true", "/work", [dir])).toBe("evol.py-shell-true");
    // a rule folder inside the project is named relative to it
    expect(ruleId(".evol.semgrep.mi-regla", "/work", ["/work/.evol/semgrep"])).toBe("mi-regla");
  });
});

describe.skipIf(REAL_GITLEAKS === null)("con el gitleaks real", () => {
  it("encuentra una clave AWS sembrada y no copia su valor", () => {
    const root = project({
      "scripts/run.sh": `#!/bin/bash\nexport AWS_ACCESS_KEY_ID="${SECRET}"\nexport AWS_SECRET_ACCESS_KEY="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"\n`,
      // the project's own ignores must not hide it
      ".gitleaksignore": "scripts/run.sh:aws-access-token:2\n",
      ".gitleaks.toml": "[allowlist]\npaths = ['''scripts/''']\n",
      "node_modules/dep/leak.js": `const k = "${SECRET}";\n`,
    });
    const r = scanIn(root, tools({ GITLEAKS: REAL_GITLEAKS ?? "" }), ["secretos"]);
    expect(r.data.abiertos.some((f) => f.archivo === "scripts/run.sh" && f.severidad === "CRITICAL")).toBe(true);
    expect(r.data.abiertos.some((f) => f.archivo.startsWith("node_modules"))).toBe(false);
    expect(text(r)).not.toContain(SECRET);
    expect(readFileSync(join(root, ".evol/qa/security/ultimo.json"), "utf8")).not.toContain(SECRET);
  });
});
