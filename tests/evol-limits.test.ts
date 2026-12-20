import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, stubExt, tempDir, write } from "./evol-e4c-support.ts";
import { safeProjectPath, writeGeneratedFile } from "../lib/evol/files.ts";
import { minimalEnv, runBounded, runBoundedAsync } from "../lib/evol/process.ts";
import { INSTALL_HINT, missingMessage, toolEnvName, toolPath, ToolUnavailableError } from "../lib/evol/tools.ts";
import { t } from "../lib/evol/i18n.ts";

const script = (body: string): string => {
  const dir = tempDir("evol-limits-");
  const file = join(dir, "tool" + stubExt(".sh"));
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
};

describe("procesos externos acotados (D8)", () => {
  it("el entorno mínimo no deja pasar las variables del padre, salvo la lista permitida", () => {
    const parent = { PATH: "/usr/bin", HOME: "/h", GITHUB_TOKEN: "ghp_x", AWS_SECRET_ACCESS_KEY: "s", HTTPS_PROXY: "http://p" };
    expect(minimalEnv({}, parent)).toEqual({ PATH: "/usr/bin", HOME: "/h" });
    expect(minimalEnv({ network: true }, parent)).toEqual({ PATH: "/usr/bin", HOME: "/h", HTTPS_PROXY: "http://p" });
    expect(minimalEnv({ env: { A: "1" } }, parent)).toEqual({ PATH: "/usr/bin", HOME: "/h", A: "1" });
  });

  it("el programa no ve los secretos del entorno del padre", () => {
    process.env["EVOL_TEST_SECRET"] = "no-debe-verse";
    try {
      const r = runBounded(script('echo "[$EVOL_TEST_SECRET]"'), [], { timeoutMs: 10_000, maxOutputBytes: 1024 });
      expect(r.status).toBe(0);
      expect(r.stdout.trim()).toBe("[]");
    } finally {
      delete process.env["EVOL_TEST_SECRET"];
    }
  });

  it("no hay shell: los argumentos no se interpretan", () => {
    const dir = tempDir("evol-noshell-");
    const r = runBounded(script('echo "$1"'), [`; touch ${join(dir, "pwned")}`], { timeoutMs: 10_000, maxOutputBytes: 1024 });
    expect(r.stdout).toContain("touch");
    expect(existsSync(join(dir, "pwned"))).toBe(false);
  });

  it("un programa que no termina se mata al cumplirse el plazo", () => {
    const started = Date.now();
    const r = runBounded(script("sleep 30"), [], { timeoutMs: 300, maxOutputBytes: 1024 });
    expect(r.timedOut).toBe(true);
    expect(r.error).toBe(t("process.timeout"));
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("un programa que imprime de más se corta al llegar al tope", () => {
    const r = runBounded(script("yes x | head -c 1000000"), [], { timeoutMs: 10_000, maxOutputBytes: 1000 });
    expect(r.truncated).toBe(true);
    expect(r.error).toBe(t("process.output_limit"));
  });

  it("un programa que no existe se dice, sin lanzar", () => {
    const r = runBounded("/no/existe/nada", [], { timeoutMs: 1000, maxOutputBytes: 1024 });
    expect(r.status).toBeNull();
    expect(r.error).toBe(t("process.not_found"));
  });

  it("la versión asíncrona respeta los mismos límites", async () => {
    const slow = await runBoundedAsync(script("sleep 30"), [], { timeoutMs: 300, maxOutputBytes: 1024 });
    expect(slow.timedOut).toBe(true);
    const big = await runBoundedAsync(script("yes x | head -c 1000000"), [], { timeoutMs: 10_000, maxOutputBytes: 1000 });
    expect(big.truncated).toBe(true);
  });
});

describe("archivos generados (D8)", () => {
  it("escribe dentro del proyecto, crea las carpetas y no deja temporales", () => {
    const root = tempDir();
    const file = writeGeneratedFile(root, "out/a/b.txt", "hola");
    expect(readFileSync(file, "utf8")).toBe("hola");
    expect(existsSync(join(root, "out/a/.b.txt.tmp"))).toBe(false);
  });

  it("rechaza una ruta absoluta, con «..» o con caracteres de control", () => {
    const root = tempDir();
    for (const rel of ["/etc/x", "../x", "a/../../x", "a\u0000b", ""]) {
      expect(() => safeProjectPath(root, rel), JSON.stringify(rel)).toThrow();
    }
  });

  it("rechaza una carpeta que es un enlace simbólico hacia fuera, exista o no el destino", () => {
    const root = tempDir();
    const fuera = tempDir("evol-fuera-");
    symlinkSync(fuera, join(root, "enlace"));
    expect(() => writeGeneratedFile(root, "enlace/x.txt", "x")).toThrow();
    expect(existsSync(join(fuera, "x.txt"))).toBe(false);
    symlinkSync(join(fuera, "no-existe"), join(root, "roto"));
    expect(() => writeGeneratedFile(root, "roto/x.txt", "x")).toThrow();
  });

  it("no escribe a través de un enlace simbólico que ya es el archivo", () => {
    const root = tempDir();
    const fuera = tempDir("evol-fuera-");
    write(fuera, "real.txt", "intacto");
    mkdirSync(join(root, "out"));
    symlinkSync(join(fuera, "real.txt"), join(root, "out/x.txt"));
    expect(() => writeGeneratedFile(root, "out/x.txt", "pisado")).toThrow();
    expect(readFileSync(join(fuera, "real.txt"), "utf8")).toBe("intacto");
  });

  it("un archivo por encima del tope no se escribe", () => {
    const root = tempDir();
    expect(() => writeGeneratedFile(root, "grande.bin", Buffer.alloc(2048), { maxBytes: 1024 })).toThrow();
    expect(existsSync(join(root, "grande.bin"))).toBe(false);
  });
});

describe("herramientas externas opcionales (D8)", () => {
  it("el nombre de la variable de ajuste sale del nombre de la herramienta", () => {
    expect(toolEnvName("osv-scanner")).toBe("EVOL_DRIVEN_TOOL_OSV_SCANNER");
    expect(toolEnvName("dot")).toBe("EVOL_DRIVEN_TOOL_DOT");
  });

  it("un valor vacío significa «no instalada» y uno ejecutable se usa tal cual", () => {
    const bin = script("exit 0");
    expect(toolPath("gitleaks", { EVOL_DRIVEN_TOOL_GITLEAKS: "" })).toBeNull();
    expect(toolPath("gitleaks", { EVOL_DRIVEN_TOOL_GITLEAKS: bin })).toBe(bin);
    expect(toolPath("gitleaks", { EVOL_DRIVEN_TOOL_GITLEAKS: "/no/existe" })).toBeNull();
  });

  it("sin la herramienta, el mensaje dice dónde conseguirla y es el mismo en cada sitio", () => {
    const message = missingMessage("gitleaks");
    expect(message).toContain(INSTALL_HINT["gitleaks"]);
    const error = new ToolUnavailableError("Graphviz (dot)", "instálalo");
    expect(error.message).toContain("Graphviz (dot)");
    expect(error.message).toContain("instálalo");
  });
});
