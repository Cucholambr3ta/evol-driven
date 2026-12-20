import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, makeContext, stubExt, tempDir, write } from "./evol-e4c-support.ts";
import { parseConfig } from "../lib/evol/config.ts";
import { approveWithController, ensureProjectKey, snapshotArtifacts } from "../lib/evol/controller.ts";
import { buildExport } from "../lib/evol/export.ts";
import { journalAppend } from "../lib/evol/journal.ts";
import { controllerOf } from "../lib/evol/pipeline.ts";
import type { PipelineContext } from "../lib/evol/pipeline.ts";
import type { GraphProvider } from "../lib/evol/diagrams/data.ts";
import { graphvizVersion } from "../lib/evol/diagrams/layout.ts";
import type { CodeGraph, EdgeKind, EdgeRow, NodeRow } from "../lib/evol/diagrams/model.ts";
import { generateReport } from "../lib/evol/report/index.ts";
import { compileDocx, fitFigure, TOC_MARKER } from "../lib/evol/report/docx.ts";
import { renderMarkdown } from "../lib/evol/report/markdown.ts";
import type { ReportDoc } from "../lib/evol/report/model.ts";
import { toolPath } from "../lib/evol/tools.ts";

// Graphviz is optional (D8). Without it, a stand-in that only places boxes on a grid answers `dot -Tplain`: the tests
// check what is drawn (which nodes, which labels), not where Graphviz would put it. With the real one, the real one runs.
const realDot = toolPath("dot");
if (realDot === null) {
  const dir = tempDir("evol-fake-dot-");
  const bin = join(dir, "dot" + stubExt(".cjs"));
  writeFileSync(
    bin,
    `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "-V") { process.stderr.write("dot - graphviz version 0.0.0 (stand-in for the tests)\\n"); process.exit(0); }
const src = fs.readFileSync(args[args.length - 1], "utf8");
const nodes = [...src.matchAll(/^(n\\d+) \\[width=([\\d.]+), height=([\\d.]+)\\];$/gm)].map((m) => ({ name: m[1], w: Number(m[2]), h: Number(m[3]) }));
const edges = [...src.matchAll(/^(n\\d+) -> (n\\d+);$/gm)].map((m) => ({ from: m[1], to: m[2] }));
const cols = Math.max(1, Math.ceil(Math.sqrt(nodes.length)));
const at = new Map();
const out = [];
let W = 1, H = 1;
nodes.forEach((nd, i) => { const x = (i % cols) * 3 + 1.5, y = Math.floor(i / cols) * 2 + 1; at.set(nd.name, [x, y]); W = Math.max(W, x + 1.5); H = Math.max(H, y + 1); });
out.push("graph 1 " + W + " " + H);
for (const nd of nodes) { const [x, y] = at.get(nd.name); out.push("node " + nd.name + " " + x + " " + (H - y) + " " + nd.w + " " + nd.h + " x solid box black lightgrey"); }
for (const e of edges) { const [x1, y1] = at.get(e.from); const [x2, y2] = at.get(e.to); out.push("edge " + e.from + " " + e.to + " 2 " + x1 + " " + (H - y1) + " " + x2 + " " + (H - y2) + " solid black"); }
out.push("stop");
process.stdout.write(out.join("\\n") + "\\n");
`,
  );
  chmodSync(bin, 0o755);
  process.env["EVOL_DRIVEN_TOOL_DOT"] = bin;
}


const has = (command: string): boolean => {
  const bin = toolPath(command as "wordcraft-cli");
  return bin !== null && spawnSync(bin, ["--help"], { encoding: "utf8" }).error === undefined;
};
const hasWord = has("wordcraft-cli");
const hasPdf = spawnSync("pdfcraft-cli", ["--help"], { encoding: "utf8" }).error === undefined;
const hasVector = has("vectorcraft-cli");
const hasUnzip = spawnSync("unzip", ["-v"], { encoding: "utf8" }).error === undefined;
const fullToolchain = realDot !== null && hasWord && hasPdf && hasVector;

const SPEC =
  "# Spec\n\n## Criterios de aceptación\n\n- CA-1: el usuario inicia sesión\n- CA-2: el usuario cierra sesión\n- CA-3: se registra el acceso\n";
const FEATURE =
  "@CA-1\nFeature: Sesión\n  Como lectora, quiero ver el estado\n\n  @CA-2\n  Scenario: ver el estado\n    Given un proyecto\n";

/** The graph of the code `reportProject` writes (a fixture: the indexer is E4b's). */
function reportGraph(): CodeGraph {
  const nodes: NodeRow[] = [];
  const edges: EdgeRow[] = [];
  const file = (path: string): void => void nodes.push({ id: path, kind: "file", name: path.split("/").pop() ?? path, file: path, start_line: 1, end_line: 1 });
  const fn = (path: string, name: string): string => {
    const id = `${path}#${name}`;
    nodes.push({ id, kind: "function", name, file: path, start_line: 1, end_line: 3 });
    edges.push({ src: path, dst: id, kind: "CONTAINS" }, { src: path, dst: id, kind: "EXPORTS" });
    return id;
  };
  for (const f of ["src/core/util.ts", "src/core/helper.ts", "src/app/main.ts"]) file(f);
  const util = fn("src/core/util.ts", "util");
  const help = fn("src/core/helper.ts", "help");
  const main = fn("src/app/main.ts", "main");
  edges.push({ src: "src/core/helper.ts", dst: "src/core/util.ts", kind: "IMPORTS" }, { src: "src/app/main.ts", dst: "src/core/helper.ts", kind: "IMPORTS" });
  edges.push({ src: help, dst: util, kind: "CALLS" }, { src: main, dst: help, kind: "CALLS" });
  return { nodes, edges, byId: new Map(nodes.map((nd) => [nd.id, nd])) };
}
const graph: GraphProvider = () => reportGraph();

/** A project with code, criteria, a feature with an actor, two approvals, a lesson and a brand. */
function reportProject(brand?: { name?: string; color?: string }): PipelineContext {
  const ctx = makeContext(["SDD", "BDD", "TDD"], brand ? { report: { brand } } : {});
  const root = ctx.root;
  write(root, "docs/specs/SPEC.md", SPEC);
  write(root, "tests/features/sesion.feature", FEATURE);
  write(root, "tests/unit/sesion.test.ts", 'it("CA-2: cierra la sesión", () => {});\n');
  write(root, "src/core/util.ts", "export function util(): number {\n  return 1;\n}\n");
  write(root, "src/core/helper.ts", 'import { util } from "./util.js";\nexport function help(): number {\n  return util();\n}\n');
  write(root, "src/app/main.ts", 'import { help } from "../core/helper.js";\nexport function main(): number {\n  return help() + help();\n}\n');
  write(root, "lecciones.md", "# Lecciones\n\n### Probar migraciones — 2026-10-01\n\ncon datos reales\n");
  write(root, "docs/adr/001-base.md", "# Usar SQLite para el índice\n\nTexto.\n");
  const controller = controllerOf(ctx);
  ensureProjectKey(controller);
  for (const phase of ["briefing", "spec"] as const) {
    approveWithController(controller, { phase, approver: "tester", artifacts: snapshotArtifacts(controller, ["evol.config.json"]).artifacts });
  }
  journalAppend(root, "memory-add", { tipo: "decision", drawer: "x" });
  return ctx;
}

const report = (ctx: PipelineContext, formato: "docx" | "pdf" | "ambos" | "md", salida = "out") => generateReport(ctx, { formato, salida, graph });

function pdfText(file: string): string {
  return spawnSync("pdfcraft-cli", ["text", file], { encoding: "utf8" }).stdout.replace(/\s+/g, " ");
}

describe("ajuste de los diagramas a la página", () => {
  it("un diagrama ancho va en una página horizontal y llena su ancho", () => {
    const fit = fitFigure(4000, 1000);
    expect(fit.orientation).toBe("landscape");
    expect(fit.widthPt).toBeLessThanOrEqual(714);
    expect(fit.widthPt).toBeGreaterThan(600);
  });

  it("un diagrama alto va en vertical y no se amplía por encima de lo razonable", () => {
    expect(fitFigure(800, 2400).orientation).toBe("portrait");
    expect(fitFigure(200, 100).widthPt).toBeLessThanOrEqual(Math.ceil(200 * 0.375 * 1.25));
  });

  it("deja sitio para el título, la fuente y la leyenda", () => {
    const { widthPt } = fitFigure(1200, 1700);
    expect(widthPt * (1700 / 1200)).toBeLessThanOrEqual(698 - 100);
  });
});

describe("compilación del documento", () => {
  const doc: ReportDoc = {
    title: "Informe de proyecto — demo",
    project: "demo",
    brand: { name: "Acme", color: "1F6F5B" },
    date: "2026-10-22",
    blocks: [
      { t: "cover", brand: "Acme", title: "Informe", subtitle: "demo", lines: ["Fase: build"] },
      { t: "pagebreak" },
      { t: "toc" },
      { t: "pagebreak" },
      { t: "h1", text: "1. Uno" },
      { t: "table", columns: ["A", "B"], rows: [["1", "2"]] },
    ],
  };
  const commands = compileDocx(doc);
  const names = commands.map((c) => c.command);

  it("fija A4, los márgenes, el pie «Página X de Y» y el encabezado con la marca", () => {
    expect(commands[0]).toMatchObject({ command: "file.properties", params: { author: "Acme" } });
    expect(commands).toContainEqual({ command: "layout.size", params: { name: "A4" } });
    expect(commands).toContainEqual({
      command: "insert.field",
      params: { instr: "NUMPAGES", result: "1" },
    });
    expect(commands).toContainEqual({ command: "text.insert", params: { text: "Acme · demo" } });
    expect(names).toContain("layout.differentFirstPage");
  });

  it("la portada lleva el color de la marca y la tabla su cabecera sombreada", () => {
    expect(commands).toContainEqual({ command: "format.color", params: { color: "1F6F5B" } });
    expect(commands).toContainEqual({ command: "table.shading", params: { color: "1F6F5B" } });
    expect(names).toContain("table.repeatHeader");
  });

  it("el índice se coloca al final, sustituyendo el marcador", () => {
    const tail = names.slice(-5);
    expect(tail).toEqual([
      "caret.docStart",
      "select.text",
      "text.delete",
      "references.toc",
      "references.updateFields",
    ]);
    const typed = commands.filter(
      (c) => c.command === "text.insert" && c.params?.["text"] === TOC_MARKER,
    );
    expect(typed).toHaveLength(1);
  });

  it("tras dar formato vuelve al final del documento para que el párrafo nuevo no se cuele antes", () => {
    // The header paints inside its own story and must not leave it; every body paint returns.
    const afterPaint = commands
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => c.command === "select.collapse")
      .map(({ i }) => names[i + 1]);
    expect(afterPaint).toContain("caret.docEnd");
  });
});

describe("informe en Markdown", () => {
  it("convierte los bloques y enlaza los diagramas como SVG", () => {
    const md = renderMarkdown({
      title: "t",
      project: "demo",
      brand: { name: null, color: "44546A" },
      date: "2026-10-22",
      blocks: [
        { t: "cover", brand: null, title: "Informe", subtitle: "demo", lines: ["Fase: build"] },
        { t: "toc" },
        { t: "h1", text: "1. Uno" },
        { t: "table", columns: ["A", "B"], rows: [["x|y", "2"]] },
        {
          t: "diagram",
          figure: {
            numero: 1,
            titulo: "Diagrama de clases",
            fuente: "Índice",
            nota: "una nota",
            caption: "Diagrama de clases",
            file: "diagramas/01-clases.svg",
            png: null,
            svg: "<svg/>",
          },
        },
      ],
    });
    expect(md).toContain("# Informe");
    expect(md).toContain("- 1. Uno");
    expect(md).toContain("| x\\|y | 2 |");
    expect(md).toContain("![Diagrama de clases](diagramas/01-clases.svg)");
    expect(md).toContain("_Nota: una nota_");
  });
});

describe("informe en Markdown (criterios 29 y 30)", () => {
  const ctx = reportProject({ name: "Acme Labs", color: "#1F6F5B" });
  const root = ctx.root;
  const result = report(ctx, "md");
  const md = readFileSync(join(root, "out/informe.md"), "utf8");

  it("produce Markdown con los diagramas enlazados como SVG, solo con Graphviz", () => {
    expect(result.archivos).toEqual([join(root, "out/informe.md")]);
    expect(md).toContain("# Informe de proyecto");
    expect(readdirSync(join(root, "out/diagramas")).filter((f) => f.endsWith(".svg")).length).toBeGreaterThanOrEqual(10);
    expect(md).toContain("![Diagrama de objetos](diagramas/02-objetos.svg)");
    for (const title of [
      "1. Resumen ejecutivo",
      "2. Pipeline y aprobaciones",
      "3. Disciplinas por módulo y fase",
      "4. Trazabilidad",
      "5. Modelo UML",
      "6. Arquitectura",
      "7. Decisiones y lecciones",
      "8. Anexos",
    ]) {
      expect(md, title).toContain(title);
    }
  });

  it("no contiene la clave del gate, firmas ni el contenido de la memoria (criterio 30)", () => {
    const controller = controllerOf(ctx);
    const key = readFileSync(join(controller.stateDir, "keys", `${controller.projectId}.key`), "utf8").trim();
    expect(key.length).toBeGreaterThan(30);
    expect(md).not.toContain(key);
    expect(md).not.toMatch(/signature|nonce|previous_hash/);
    expect(md).toContain("1 de tipo decision");
    expect(md).toContain("no se incluye en este informe");
  });

  it("las cifras coinciden con la exportación", () => {
    const data = buildExport(ctx);
    expect(data.aprobaciones.entradas.length).toBe(2);
    expect(md).toContain(`Aprobaciones registradas: ${data.aprobaciones.entradas.length}`);
    expect(md).toContain(
      `Criterios de aceptación CA-n: ${data.cobertura.criterios.length}; sin escenario: ${data.cobertura.sinEscenario.length}; sin prueba: ${data.cobertura.sinPrueba.length}`,
    );
    for (const a of data.aprobaciones.entradas) expect(md).toContain(`${a.huella.slice(0, 16)}…`);
  });

  it("incluye la lección y el ADR (los criterios CA-n llegan con la cobertura de E4b)", () => {
    expect(md).toContain("Probar migraciones");
    expect(md).toContain("Usar SQLite para el índice");
  });

  it("la marca configurada aparece en la portada", () => {
    expect(md.split("\n").slice(0, 3).join("\n")).toContain("Acme Labs");
  });

  it("sin un índice de código, los diagramas de código dicen que no aplican y el informe sale igual", () => {
    const bare = reportProject();
    const r = generateReport(bare, { formato: "md", salida: "sin-indice" });
    expect(r.diagramas.noAplican).toBeGreaterThan(0);
    expect(readFileSync(join(bare.root, "sin-indice/informe.md"), "utf8")).toContain("índice de código no está disponible");
  });
});

describe("el informe y sus límites", () => {
  it("una carpeta de salida fuera del proyecto se rechaza y no se escribe nada", () => {
    const ctx = reportProject();
    const outside = tempDir("evol-report-outside-");
    for (const salida of [outside, "../fuera"]) {
      expect(() => report(ctx, "md", salida), salida).toThrow();
    }
    expect(readdirSync(outside)).toEqual([]);
  });

  it("una carpeta de salida que es un enlace simbólico hacia fuera se rechaza", () => {
    const ctx = reportProject();
    const outside = tempDir("evol-report-outside-");
    symlinkSync(outside, join(ctx.root, "enlace"));
    expect(() => report(ctx, "md", "enlace")).toThrow();
    expect(readdirSync(outside)).toEqual([]);
  });

  it("un tope de tamaño pequeño hace fallar la escritura y no deja un archivo a medias", () => {
    const ctx = reportProject();
    expect(() => generateReport(ctx, { formato: "md", salida: "tope", graph, maxBytes: 200 })).toThrow();
    const files = existsSync(join(ctx.root, "tope")) ? readdirSync(join(ctx.root, "tope"), { recursive: true }).map(String) : [];
    expect(files.filter((f) => f.endsWith(".svg") || f.endsWith(".md"))).toEqual([]);
  });
});

describe("el informe sin las herramientas (criterio 29)", () => {
  const ctx = reportProject();

  it("sin WordCraft falla y ofrece --formato md; no escribe nada", () => {
    const saved = process.env["EVOL_DRIVEN_TOOL_WORDCRAFT_CLI"];
    process.env["EVOL_DRIVEN_TOOL_WORDCRAFT_CLI"] = "";
    try {
      let message = "";
      try {
        report(ctx, "ambos", "informe");
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toContain("WordCraft");
      expect(message).toContain("--formato md");
      expect(existsSync(join(ctx.root, "informe"))).toBe(false);
    } finally {
      if (saved === undefined) delete process.env["EVOL_DRIVEN_TOOL_WORDCRAFT_CLI"];
      else process.env["EVOL_DRIVEN_TOOL_WORDCRAFT_CLI"] = saved;
    }
  });

  it("sin Graphviz falla con un mensaje claro, también en Markdown, y no escribe nada", () => {
    const saved = process.env["EVOL_DRIVEN_TOOL_DOT"];
    process.env["EVOL_DRIVEN_TOOL_DOT"] = "";
    try {
      for (const formato of ["md"] as const) {
        expect(() => report(ctx, formato, "sin-dot"), formato).toThrow(/Graphviz \(dot\) no está disponible/);
      }
      expect(existsSync(join(ctx.root, "sin-dot"))).toBe(false);
    } finally {
      if (saved === undefined) delete process.env["EVOL_DRIVEN_TOOL_DOT"];
      else process.env["EVOL_DRIVEN_TOOL_DOT"] = saved;
    }
  });
});

describe.skipIf(!fullToolchain)("evol report en DOCX y PDF (criterios 25, 26, 28 y 31)", () => {
  const ctx = reportProject({ name: "Acme Labs", color: "#1F6F5B" });
  const root = ctx.root;
  const run = report(ctx, "ambos");
  const docx = join(root, "out/informe.docx");
  const pdf = join(root, "out/informe.pdf");

  it("genera ambos archivos y WordCraft y PdfCraft los validan (criterio 25)", () => {
    expect(run.archivos).toHaveLength(2);
    const w = JSON.parse(spawnSync("wordcraft-cli", ["info", docx], { encoding: "utf8" }).stdout);
    expect(w.pages).toBeGreaterThan(8);
    const p = JSON.parse(spawnSync("pdfcraft-cli", ["info", pdf], { encoding: "utf8" }).stdout);
    expect(p.pages).toBe(w.pages);
    expect(p.title).toBe(
      "Informe de proyecto — demo".replace("demo", ctx.config.name),
    );
    const check = spawnSync("pdfcraft-cli", ["check", pdf], { encoding: "utf8" });
    expect(check.status, check.stdout).toBe(0);
    expect(`${check.stdout}${check.stderr}`).toContain('"ok": 1');
  });

  it("tiene las 8 secciones y los 14 tipos de diagrama, cada uno generado o «no aplica» (criterio 26)", () => {
    const text = pdfText(pdf);
    for (const title of [
      "Contenido",
      "1. Resumen ejecutivo",
      "2. Pipeline y aprobaciones",
      "3. Disciplinas por módulo y fase",
      "4. Trazabilidad de criterios de aceptación",
      "5. Modelo UML",
      "6. Arquitectura del código y mapa de riesgo",
      "7. Decisiones y lecciones",
      "8. Anexos",
    ]) {
      expect(text, title).toContain(title);
    }
    for (const tipo of [
      "Clases",
      "Objetos",
      "Componentes",
      "Estructura compuesta",
      "Paquetes",
      "Despliegue",
      "Perfiles",
      "Casos de uso",
      "Actividad",
      "Máquina de estados",
      "Secuencia",
      "Comunicación",
      "Tiempos",
      "Visión de interacción",
    ]) {
      expect(text, tipo).toContain(tipo);
    }
    expect(text).toMatch(/Figura 1/);
  });

  it("las cifras del PDF coinciden con evol export (criterio 28)", () => {
    const text = pdfText(pdf);
    const data = buildExport(ctx);
    expect(text).toContain(`Aprobaciones registradas: ${data.aprobaciones.entradas.length}`);
    expect(text).toContain(
      `Criterios de aceptación CA-n: ${data.cobertura.criterios.length}; sin escenario: ${data.cobertura.sinEscenario.length}; sin prueba: ${data.cobertura.sinPrueba.length}`,
    );
    expect(text).toContain(`Fase: ${data.pipeline.fase}`);
    expect(text).toContain(data.proyecto.nombre);
    for (const a of data.aprobaciones.entradas) expect(text).toContain(a.huella.slice(0, 16));
  });

  it("la marca aparece en la portada y en el encabezado, y la portada no lleva encabezado (criterio 31)", () => {
    const first = spawnSync("pdfcraft-cli", ["text", pdf, "--page", "1"], {
      encoding: "utf8",
    }).stdout;
    const second = spawnSync("pdfcraft-cli", ["text", pdf, "--page", "2"], {
      encoding: "utf8",
    }).stdout;
    expect(first).toContain("Acme Labs");
    expect(first).not.toContain("Acme Labs ·");
    expect(second).toContain("Acme Labs ·");
    expect(second).toContain("Página 2 de");
  });

  it.skipIf(!hasUnzip)("el color de la marca está en la cabecera de las tablas", () => {
    const xml = spawnSync("unzip", ["-p", docx, "word/document.xml"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }).stdout;
    expect(xml.toUpperCase()).toContain("1F6F5B");
  });

  it("sin marca el informe es neutro: ni nombre de marca ni color propio", () => {
    const neutralCtx = reportProject();
    const neutral = neutralCtx.root;
    report(neutralCtx, "ambos");
    const text = pdfText(join(neutral, "out/informe.pdf"));
    expect(text).not.toContain("Acme");
    const xml = spawnSync("unzip", ["-p", join(neutral, "out/informe.docx"), "word/document.xml"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }).stdout;
    if (hasUnzip) {
      expect(xml.toUpperCase()).toContain("44546A");
      expect(xml.toUpperCase()).not.toContain("1F6F5B");
    }
  });

  it("--formato pdf deja solo el PDF y --formato docx solo el DOCX", () => {
    const onlyCtx = reportProject();
    const only = onlyCtx.root;
    report(onlyCtx, "pdf", "p");
    expect(existsSync(join(only, "p/informe.pdf"))).toBe(true);
    expect(existsSync(join(only, "p/informe.docx"))).toBe(false);
    report(onlyCtx, "docx", "d");
    expect(existsSync(join(only, "d/informe.docx"))).toBe(true);
    expect(existsSync(join(only, "d/informe.pdf"))).toBe(false);
  });
});


describe("configuración de la marca", () => {
  it("acepta #RRGGBB y rechaza un color mal escrito", () => {
    const base = { name: "demo", version: 1, codeIntel: "native", memory: { enabled: false }, modules: [{ name: "app", root: ".", disciplinas: ["SDD"] }] };
    expect(
      parseConfig({ ...base, report: { brand: { name: "X", color: "#1F6F5B" } } }).report?.brand
        ?.color,
    ).toBe("#1F6F5B");
    expect(() => parseConfig({ ...base, report: { brand: { color: "verde" } } })).toThrow(/color/);
    expect(parseConfig(base).report).toBeUndefined();
  });
});
