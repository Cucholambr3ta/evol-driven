import { spawnSync } from "node:child_process";
import { chmodSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, makeContext, stubExt, tempDir, write } from "./evol-e4c-support.ts";
import { journalAppend } from "../lib/evol/journal.ts";
import type { PipelineContext } from "../lib/evol/pipeline.ts";
import { formatDuration, parseFeatureActors, timingSegments } from "../lib/evol/diagrams/behavior.ts";
import type { GraphProvider } from "../lib/evol/diagrams/data.ts";
import { DIAGRAM_COUNT, generateDiagrams as generate } from "../lib/evol/diagrams/index.ts";
import type { Diagram, DiagramOptions } from "../lib/evol/diagrams/index.ts";
import { graphvizVersion } from "../lib/evol/diagrams/layout.ts";
import type { CodeGraph, EdgeKind, EdgeRow, NodeRow } from "../lib/evol/diagrams/model.ts";
import { rasterize } from "../lib/evol/diagrams/raster.ts";
import { esc, n, textWidth } from "../lib/evol/diagrams/svg.ts";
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

const hasVectorCraft = toolPath("vectorcraft-cli") !== null && spawnSync("vectorcraft-cli", ["--help"], { encoding: "utf8" }).error === undefined;

/** The graph the native indexer of E4b would give for the code of `codeProject` (a fixture: this stage does not index code). */
function fixtureGraph(): CodeGraph {
  const nodes: NodeRow[] = [];
  const edges: EdgeRow[] = [];
  const file = (path: string): void => void nodes.push({ id: path, kind: "file", name: path.split("/").pop() ?? path, file: path, start_line: 1, end_line: 1 });
  const symbol = (path: string, name: string, kind: string, parent?: string): string => {
    const id = `${path}#${name}`;
    nodes.push({ id, kind, name: name.split(".").pop() ?? name, file: path, start_line: 1, end_line: 3 });
    edges.push({ src: parent ?? path, dst: id, kind: "CONTAINS" });
    if (!parent) edges.push({ src: path, dst: id, kind: "EXPORTS" });
    return id;
  };
  const edge = (src: string, dst: string, kind: EdgeKind): void => void edges.push({ src, dst, kind });
  for (const f of ["src/core/util.ts", "src/core/helper.ts", "src/app/base.ts", "src/app/main.ts"]) file(f);
  const util = symbol("src/core/util.ts", "util", "function");
  const help = symbol("src/core/helper.ts", "help", "function");
  const base = symbol("src/app/base.ts", "Base", "class");
  const hello = symbol("src/app/base.ts", "Base.hello", "method", base);
  const child = symbol("src/app/base.ts", "Child", "class");
  const run = symbol("src/app/base.ts", "Child.run", "method", child);
  const main = symbol("src/app/main.ts", "main", "function");
  edge(child, base, "EXTENDS");
  edge("src/core/helper.ts", "src/core/util.ts", "IMPORTS");
  edge("src/app/main.ts", "src/core/helper.ts", "IMPORTS");
  edge("src/app/main.ts", "src/app/base.ts", "IMPORTS");
  edge(help, util, "CALLS");
  edge(run, hello, "CALLS");
  edge(main, run, "CALLS");
  edge(main, help, "CALLS");
  return { nodes, edges, byId: new Map(nodes.map((nd) => [nd.id, nd])) };
}
const graph: GraphProvider = () => fixtureGraph();

/** The diagrams of a context, with the fixture graph unless the test says it has none. */
const generateDiagrams = (ctx: PipelineContext, options: DiagramOptions & { only?: number[]; graph?: GraphProvider | null } = {}): Diagram[] => {
  const { graph: given, ...rest } = options;
  return generate(ctx, { ...rest, ...(given === null ? {} : { graph: given ?? graph }) });
};

/** A small project with real code, a feature with an actor, Docker, compose and CI. */
function codeProject(overrides = {}): PipelineContext {
  const ctx = makeContext(["SDD", "TDD"], overrides);
  const root = ctx.root;
  write(root, "src/core/util.ts", "export function util(): number {\n  return 1;\n}\n");
  write(
    root,
    "src/core/helper.ts",
    'import { util } from "./util.js";\nexport function help(): number {\n  return util();\n}\n',
  );
  write(
    root,
    "src/app/base.ts",
    'export class Base {\n  hello(): string {\n    return "x";\n  }\n}\nexport class Child extends Base {\n  run(): string {\n    return this.hello();\n  }\n}\n',
  );
  write(
    root,
    "src/app/main.ts",
    'import { help } from "../core/helper.js";\nimport { Child } from "./base.js";\nexport function main(): number {\n  new Child().run();\n  return help();\n}\n',
  );
  write(
    root,
    "tests/features/sesion.feature",
    "Feature: Sesión\n  Como lectora, quiero ver el estado para saber en qué fase estoy\n\n  Scenario: Ver el estado\n    Given un proyecto\n    When consulto\n    Then veo la fase\n",
  );
  write(
    root,
    "Dockerfile",
    'FROM node:24 AS build\nRUN npm ci\nFROM node:24-slim AS runtime\nCOPY --from=build /app /app\nCMD ["node", "main.js"]\n',
  );
  write(
    root,
    "compose.yaml",
    "services:\n  web:\n    build: .\n    ports: ['3000:3000']\n    depends_on: [db]\n  db:\n    image: postgres:17\n    volumes: ['data:/var/lib/postgresql']\nvolumes:\n  data: {}\n",
  );
  write(
    root,
    ".github/workflows/ci.yml",
    "name: CI\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n  docker:\n    runs-on: ubuntu-latest\n    needs: test\n",
  );
  return ctx;
}


function byNumber(diagrams: Diagram[]): Map<number, Diagram> {
  return new Map(diagrams.map((d) => [d.numero, d]));
}

describe("utilidades SVG", () => {
  it("redondea a dos decimales y escapa el texto", () => {
    expect(n(1.23456)).toBe("1.23");
    expect(n(2)).toBe("2");
    expect(esc('a<b>&"c')).toBe("a&lt;b&gt;&amp;&quot;c");
  });

  it("estima el ancho del texto sin depender de las fuentes instaladas", () => {
    expect(textWidth("iii")).toBeLessThan(textWidth("WWW"));
    expect(textWidth("hola")).toBe(textWidth("hola"));
    expect(textWidth("")).toBe(0);
  });
});

describe("lectura de actores y tiempos", () => {
  it("encuentra el actor «Como …» de un .feature y sus escenarios", () => {
    const parsed = parseFeatureActors(
      "Feature: Cobros\n  Como cajero, quiero cobrar para cerrar la venta\n  Scenario: Cobro simple\n  Scenario: Cobro dividido\n",
    );
    expect(parsed).toEqual({
      feature: "Cobros",
      actor: "cajero",
      escenarios: ["Cobro simple", "Cobro dividido"],
    });
    expect(parseFeatureActors("Feature: Sin actor\n  Scenario: x\n").actor).toBeNull();
  });

  it("convierte el diario en tramos de trabajo y de espera", () => {
    const segments = timingSegments([
      { ts: "2026-10-01T09:00:00.000Z", type: "project-created", name: "x" },
      { ts: "2026-10-01T11:00:00.000Z", type: "approved", phase: "briefing" },
      { ts: "2026-10-01T11:30:00.000Z", type: "phase-completed", phase: "briefing", next: "spec" },
      { ts: "2026-10-02T11:30:00.000Z", type: "approved", phase: "spec" },
    ]);
    expect(segments.map((s) => [s.phase, s.kind, (s.to - s.from) / 60_000])).toEqual([
      ["briefing", "trabajo", 120],
      ["briefing", "espera", 30],
      ["spec", "trabajo", 1440],
    ]);
  });

  it("da duraciones legibles", () => {
    expect(formatDuration(10_000)).toBe("<1 min");
    expect(formatDuration(5 * 60_000)).toBe("5 min");
    expect(formatDuration(150 * 60_000)).toBe("2 h 30 min");
    expect(formatDuration(80 * 3_600_000)).toBe("3 d 8 h");
  });
});

describe("los 14 diagramas UML (criterios 26 y 27)", () => {
  const ctx = codeProject();
  const diagrams = generateDiagrams(ctx);
  const by = byNumber(diagrams);

  it("hay uno de cada tipo, con título, tipo y fuente de datos", () => {
    expect(diagrams.map((d) => d.numero)).toEqual(
      Array.from({ length: DIAGRAM_COUNT }, (_, i) => i + 1),
    );
    expect(new Set(diagrams.map((d) => d.tipo)).size).toBe(14);
    for (const d of diagrams) {
      expect(d.titulo, `${d.numero}`).not.toBe("");
      expect(d.fuente, `${d.numero}`).not.toBe("");
      if (d.estado === "ok") expect(d.svg, `${d.numero}`).toMatch(/^<svg[\s\S]*<\/svg>\n$/);
      else expect(d.motivo, `${d.numero}`).toBeTruthy();
    }
  });

  it("con datos reales los 14 se generan", () => {
    expect(diagrams.filter((d) => d.estado === "no-aplica").map((d) => d.numero)).toEqual([13]);
  });

  it("clases: muestra la herencia con la flecha hueca", () => {
    const svg = by.get(1)?.svg ?? "";
    expect(svg).toContain(">Child<");
    expect(svg).toContain(">Base<");
    expect(svg).toContain("m-hollow");
    expect(svg).toContain(">hello()<");
  });

  it("componentes y paquetes: agrupan por carpeta y cuentan las dependencias", () => {
    const components = by.get(3)?.svg ?? "";
    expect(components).toContain(">src/app<");
    expect(components).toContain(">src/core<");
    expect(components).toContain("«component»");
    const packages = by.get(5)?.svg ?? "";
    expect(packages).toContain(">src<");
    expect(packages).toContain(">core<");
  });

  it("estructura compuesta: archivos como partes y los símbolos llamados desde fuera como puertos", () => {
    const d = generateDiagrams(ctx, { only: [4], componente: "src/core" })[0];
    expect(d?.estado).toBe("ok");
    expect(d?.svg).toContain("helper.ts : archivo");
    expect(d?.svg).toContain(">help<");
    expect(d?.svg).not.toContain(">util<");
  });

  it("estructura compuesta: un componente inexistente se explica", () => {
    const d = generateDiagrams(ctx, { only: [4], componente: "nada" })[0];
    expect(d?.estado).toBe("no-aplica");
    expect(d?.motivo).toContain("no existe el componente «nada»");
  });

  it("despliegue: lee Dockerfile, compose y el workflow", () => {
    const svg = by.get(6)?.svg ?? "";
    for (const kind of ["«stage»", "«container»", "«job»", "«volume»"]) expect(svg).toContain(kind);
    expect(svg).toContain(">runtime<");
    expect(svg).toContain(">db<");
    expect(svg).toContain(">docker<");
  });

  it("perfiles: un estereotipo por disciplina activa", () => {
    const svg = by.get(7)?.svg ?? "";
    expect(svg).toContain("«SDD»");
    expect(svg).toContain("«TDD»");
    expect(svg).not.toContain("«BDD»");
  });

  it("casos de uso: el actor y el caso salen del .feature", () => {
    const svg = by.get(8)?.svg ?? "";
    expect(svg).toContain(">lectora<");
    expect(svg).toContain(">Ver el estado<");
  });

  it("actividad, máquina de estados y visión de interacción reflejan la fase actual", () => {
    expect(by.get(9)?.svg).toContain("Fase briefing");
    expect(by.get(10)?.nota).toContain("«briefing»");
    expect(by.get(14)?.svg).toContain("Aprobación de «retro»");
  });

  it("secuencia y comunicación siguen las llamadas desde el punto de entrada elegido", () => {
    expect(by.get(11)?.svg).toContain("sd Llamadas de main");
    expect(by.get(11)?.svg).toContain("sd Aprobación de una fase");
    expect(by.get(11)?.nota).toContain("src/app/main.ts#main");
    expect(by.get(12)?.svg).toContain("1: ");
    expect(by.get(12)?.nota).toContain("src/app/main.ts#main");
  });

  it("un punto de entrada que no existe o es ambiguo se explica", () => {
    const missing = generateDiagrams(ctx, { only: [12], entrada: "nope" })[0];
    expect(missing?.estado).toBe("no-aplica");
    expect(missing?.motivo).toContain("no existe el símbolo «nope»");
    const chosen = generateDiagrams(ctx, { only: [12], entrada: "help" })[0];
    expect(chosen?.estado).toBe("ok");
    expect(chosen?.nota).not.toContain("elegido automáticamente");
  });

  it("es determinista: los mismos datos dan el mismo SVG (criterio 27)", () => {
    const again = generateDiagrams(ctx);
    expect(again.map((d) => d.svg)).toEqual(diagrams.map((d) => d.svg));
  });
});

describe("diagramas sin datos: «no aplica» con el motivo, nunca inventados", () => {
  const diagrams = generateDiagrams(makeContext(["SDD"]), { graph: null });
  const by = byNumber(diagrams);

  it("sin código, sin Docker, sin actores y sin diario", () => {
    const missing = diagrams.filter((d) => d.estado === "no-aplica").map((d) => d.numero);
    expect(missing).toEqual([1, 3, 4, 5, 6, 8, 12, 13]);
    expect(by.get(1)?.motivo).toContain("índice de código no está disponible");
    expect(by.get(6)?.motivo).toContain("no tiene Dockerfile");
    expect(by.get(8)?.motivo).toContain("Como");
    expect(by.get(13)?.motivo).toContain("diario");
  });

  it("con un índice vacío dice que no hay clases, en vez de dibujar nada", () => {
    const empty: GraphProvider = () => ({ nodes: [], edges: [], byId: new Map() });
    const d = generateDiagrams(makeContext(["SDD"]), { only: [1], graph: empty })[0];
    expect(d?.estado).toBe("no-aplica");
    expect(d?.motivo).toContain("no contiene clases");
  });

  it("los que describen cómo funciona evol se generan siempre", () => {
    for (const k of [2, 7, 9, 10, 11, 14]) expect(by.get(k)?.estado, `${k}`).toBe("ok");
  });

  it("el diagrama de tiempos aparece en cuanto el diario tiene aprobaciones", () => {
    const empty = makeContext(["SDD"]);
    journalAppend(empty.root, "project-created", { name: "demo" });
    journalAppend(empty.root, "approved", { phase: "briefing", seq: 1 });
    const d = generateDiagrams(empty, { only: [13], graph: null })[0];
    expect(d?.estado).toBe("ok");
    expect(d?.svg).toContain("briefing");
  });
});

describe.skipIf(!hasVectorCraft)(
  "VectorCraft rasteriza los diagramas (criterio 27)",
  () => {
    it("los 14 se convierten a PNG sin error ni avisos de fuente", () => {
      const out = tempDir("evol-raster-");
      const diagrams = generateDiagrams(codeProject());
      for (const d of diagrams.filter((x) => x.svg)) {
        const svg = join(out, `${d.numero}.svg`);
        write(out, `${d.numero}.svg`, d.svg ?? "");
        const png = join(out, `${d.numero}.png`);
        const result = rasterize(svg, png, 1);
        expect(result.warnings, `${d.numero} ${d.tipo}`).toEqual([]);
        expect(statSync(png).size, `${d.numero}`).toBeGreaterThan(500);
      }
    });
  },
);

