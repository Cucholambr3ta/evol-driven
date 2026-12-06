import { describe, expect, it, makeContext, tempDir, write } from "./evol-e4c-support.ts";
import { comprobarDocs } from "../lib/evol/docs/check.ts";
import { loadDisciplines } from "../lib/evol/disciplines.ts";
import { defaultProviders, documentsProvider, sectionsProvider, securityScanProvider } from "../lib/evol/providers.ts";
import { verifyDiscipline } from "../lib/evol/verify.ts";
import type { Discipline } from "../lib/evol/disciplines.ts";

const cuerpo = Array.from({ length: 20 }, (_, i) => `Línea ${i}.`).join("\n");
const salida = (hallazgos: { archivo: string; mensaje: string; nivel?: string }[]): string => JSON.stringify(hallazgos);

function arbol(root: string): void {
  write(root, "docs/specs/SPEC.md", "# S\n");
  write(root, "docs/proyecto/db/a.md", `# A\n\nOrigen: docs/specs/SPEC.md\n\n${cuerpo}\n`);
  write(root, "docs/proyecto/INDEX.md", "# I\n\n- [a](db/a.md)\n");
}

describe("comprobarDocs (la comprobación de la documentación)", () => {
  it("sin ninguna carpeta de documentación no hay nada que comprobar", () => {
    const r = comprobarDocs(tempDir());
    expect(r.partes).toEqual([]);
    expect(r.hallazgos).toEqual([]);
  });

  it("un árbol consistente no da hallazgos", () => {
    const root = tempDir();
    arbol(root);
    const r = comprobarDocs(root);
    expect(r.partes).toEqual(["granular"]);
    expect(r.hallazgos).toEqual([]);
  });

  it("un bloqueo y un aviso se distinguen por su nivel", () => {
    const root = tempDir();
    arbol(root);
    write(root, "docs/proyecto/api/x.md", "# X\n\nOrigen: docs/specs/SPEC.md\n\ncorto\n");
    write(root, "docs/proyecto/INDEX.md", "# I\n\n- [a](db/a.md)\n- [x](api/x.md)\n- [r](rota.md)\n");
    const { hallazgos } = comprobarDocs(root);
    expect(hallazgos.some((h) => h.nivel === "bloqueo" && h.archivo === "docs/proyecto/INDEX.md" && h.mensaje.includes("rota.md"))).toBe(true);
    expect(hallazgos.some((h) => h.nivel === "aviso" && h.archivo === "docs/proyecto/api/x.md")).toBe(true);
  });

  it("no cita el contenido de los documentos", () => {
    const root = tempDir();
    arbol(root);
    write(root, "docs/proyecto/db/a.md", "# A\n\nCONTENIDO-SECRETO\n\ncorto\n");
    expect(salida(comprobarDocs(root).hallazgos)).not.toContain("CONTENIDO-SECRETO");
  });

  it("solo comprueba la parte pedida: un árbol de dominio roto no cuenta para la evidencia", () => {
    const root = tempDir();
    const indice = "# I\n\n| ID | Fuente | Consultada | Clasificación | Afirma |\n| --- | --- | --- | --- | --- |\n| E-1 | https://example.org | 2026-10-20 | hecho | algo |\n";
    write(root, "investigacion/t/t-evidence-index.md", indice);
    write(root, "investigacion/t/a.md", "# A\n\n[E-1]\n");
    write(root, "docs/proyecto/INDEX.md", "# I\n\n- [roto](db/x.md)\n");
    expect(comprobarDocs(root, ["evidencia"]).hallazgos).toEqual([]);
    expect(comprobarDocs(root).hallazgos.length).toBeGreaterThan(0);
  });
});

describe("los proveedores del pipeline", () => {
  it("«documentos» comprueba la parte pedida y una parte desconocida bloquea sin citar su nombre crudo", () => {
    const root = tempDir();
    arbol(root);
    expect(documentsProvider("granular", root)).toEqual([]);
    const unknown = documentsProvider("inventada\u001b[31m", root);
    expect(unknown).toHaveLength(1);
    expect(unknown[0]?.nivel).toBe("bloqueo");
    expect(unknown[0]?.mensaje).not.toContain("\u001b");
  });

  it("«secciones» pide un encabezado por sección, sin importar acentos, mayúsculas ni numeración", () => {
    const root = tempDir();
    write(root, "docs/a.md", "# A\n\n## 2. Decisión\n\nx\n");
    write(root, "docs/b.md", "# B\n\n## Contexto\n\nx\n");
    const found = sectionsProvider(root, ["docs/a.md", "docs/b.md"], [{ nombre: "decision" }, { nombre: "Contexto", motivo: "m" }]);
    expect(found).toEqual([
      { archivo: "docs/a.md", seccion: "Contexto", motivo: "m" },
      { archivo: "docs/b.md", seccion: "decision" },
    ]);
  });

  it("«secciones» da un problema, no una falta, cuando el documento no se puede leer", () => {
    const root = tempDir();
    const found = sectionsProvider(root, ["docs/no-existe.md"], [{ nombre: "x" }]);
    expect(found).toHaveLength(1);
    expect(found[0]?.problema).toBeTruthy();
  });

  it("«escaneoSeguridad» no escribe nada y avisa de la herramienta obligatoria que falta", () => {
    const root = tempDir();
    write(root, "src/x.ts", "export {};\n");
    const saved = process.env["EVOL_DRIVEN_TOOL_GITLEAKS"];
    process.env["EVOL_DRIVEN_TOOL_GITLEAKS"] = "";
    try {
      expect(securityScanProvider(root).join(" ")).toContain("gitleaks");
    } finally {
      if (saved === undefined) delete process.env["EVOL_DRIVEN_TOOL_GITLEAKS"];
      else process.env["EVOL_DRIVEN_TOOL_GITLEAKS"] = saved;
    }
  });

  it("por defecto los tres están cableados: sin ellos una fase que los necesita bloquea", () => {
    expect(Object.keys(defaultProviders())).toEqual(["documents", "sections", "securityScan"]);
    const ctx = makeContext(["GRANULAR"]);
    const granular = loadDisciplines().get("GRANULAR") as Discipline;
    arbol(ctx.root);
    const sin = verifyDiscipline(granular, { moduleName: "app", moduleRoot: ctx.root, phase: "spec" });
    const con = verifyDiscipline(granular, { moduleName: "app", moduleRoot: ctx.root, phase: "spec", providers: defaultProviders() });
    expect(sin.some((f) => /no está disponible/.test(f.mensaje))).toBe(true);
    expect(con.some((f) => /no está disponible/.test(f.mensaje))).toBe(false);
  });
});
