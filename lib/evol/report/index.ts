import { mkdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { collectInput } from "../diagrams/data.ts";
import type { GraphProvider } from "../diagrams/data.ts";
import { diagramFileName, generateFromInput } from "../diagrams/index.ts";
import type { DiagramOptions } from "../diagrams/index.ts";
import { graphvizVersion } from "../diagrams/layout.ts";
import { rasterize } from "../diagrams/raster.ts";
import { UserError } from "../errors.ts";
import { MAX_GENERATED_BYTES, safeProjectPath, writeGeneratedFile } from "../files.ts";
import { t } from "../i18n.ts";
import type { PipelineContext } from "../pipeline.ts";
import { ToolUnavailableError } from "../tools.ts";
import { buildReport } from "./build.ts";
import type { KnowledgeSource } from "./build.ts";
import { compileDocx, runWordcraft, wordcraftAvailable } from "./docx.ts";
import { renderMarkdown } from "./markdown.ts";
import { NEUTRAL_COLOR } from "./model.ts";
import type { Brand, DiagramFigure } from "./model.ts";

export type ReportFormat = "docx" | "pdf" | "ambos" | "md";
export const REPORT_FORMATS: ReportFormat[] = ["docx", "pdf", "ambos", "md"];

export interface ReportOptions extends DiagramOptions {
  formato: ReportFormat;
  /** Folder where the report and its diagrams go: inside the project (absolute, or relative to its root). */
  salida: string;
  /** YYYY-MM-DD; defaults to today. */
  fecha?: string;
  /** The code graph of the native indexer (E4b); without it the code diagrams do not apply. */
  graph?: GraphProvider;
  /** The reference sources of the knowledge registry (E4b), listed only when the project turns knowledge on. */
  knowledge?: KnowledgeSource[];
  /** The biggest file the report may produce. */
  maxBytes?: number;
}

export interface ReportResult {
  archivos: string[];
  diagramas: { generados: number; noAplican: number };
  paginas: number | null;
}

export function brandOf(ctx: PipelineContext): Brand {
  const brand = ctx.config.report?.brand;
  return {
    name: brand?.name ?? null,
    color: (brand?.color ?? NEUTRAL_COLOR).replace(/^#/, "").toUpperCase(),
  };
}

/** Width and height in pixels, read from the PNG header. */
function pngSize(path: string): { wPx: number; hPx: number } {
  const head = readFileSync(path).subarray(0, 24);
  return { wPx: head.readUInt32BE(16), hPx: head.readUInt32BE(20) };
}

/** `salida` as a path relative to the project root; a folder outside the project is refused. */
function outputFolder(root: string, salida: string): string {
  const rel = isAbsolute(salida) ? relative(realpathSync(root), salida) : salida;
  safeProjectPath(root, join(rel, "x"));
  return rel;
}

/** A file produced by an external tool must not be bigger than the cap: it is removed and the run fails. */
function enforceSize(file: string, rel: string, max: number): void {
  const size = statSync(file).size;
  if (size > max) {
    rmSync(file, { force: true });
    throw new UserError("files.too_big", { path: rel, size, max });
  }
}

/**
 * Writes the project report. DOCX and PDF need WordCraft and VectorCraft (ArtCraft); Markdown needs
 * neither. Every format needs Graphviz for the diagrams. It never switches format on its own.
 */
export function generateReport(ctx: PipelineContext, options: ReportOptions): ReportResult {
  const word = options.formato !== "md";
  if (word && !wordcraftAvailable()) {
    throw new ToolUnavailableError("WordCraft (wordcraft-cli, ArtCraft)", t("report.wordcraft_hint"));
  }
  if (graphvizVersion() === null) {
    throw new ToolUnavailableError("Graphviz (dot)", t("diagrams.graphviz_hint"));
  }
  const max = options.maxBytes ?? MAX_GENERATED_BYTES;
  const folder = outputFolder(ctx.root, options.salida);

  const input = collectInput(
    ctx,
    {
      ...(options.entrada ? { entrada: options.entrada } : {}),
      ...(options.componente ? { componente: options.componente } : {}),
    },
    options.graph,
  );
  const diagrams = generateFromInput(input);

  const figures = new Map<number, DiagramFigure>();
  for (const d of diagrams) {
    if (!d.svg) continue;
    const name = diagramFileName(d);
    const svgPath = writeGeneratedFile(ctx.root, `${folder}/diagramas/${name}`, d.svg, { maxBytes: max });
    let png: DiagramFigure["png"] = null;
    if (word) {
      const pngPath = svgPath.replace(/\.svg$/, ".png");
      rasterize(svgPath, pngPath, 2);
      enforceSize(pngPath, `${folder}/diagramas/${name.replace(/\.svg$/, ".png")}`, max);
      png = { path: pngPath, ...pngSize(pngPath) };
    }
    figures.set(d.numero, {
      numero: d.numero,
      titulo: d.titulo,
      fuente: d.fuente,
      nota: d.nota,
      caption: d.titulo,
      file: `diagramas/${name}`,
      png,
      svg: d.svg,
    });
  }

  const doc = buildReport({
    input,
    diagrams,
    figures,
    date: options.fecha ?? new Date().toISOString().slice(0, 10),
    brand: brandOf(ctx),
    ...(options.knowledge ? { knowledge: options.knowledge } : {}),
  });

  const archivos: string[] = [];
  let paginas: number | null = null;
  if (options.formato === "md") {
    archivos.push(writeGeneratedFile(ctx.root, `${folder}/informe.md`, renderMarkdown(doc), { maxBytes: max }));
  } else {
    const names = [
      ...(options.formato !== "pdf" ? ["informe.docx"] : []),
      ...(options.formato !== "docx" ? ["informe.pdf"] : []),
    ];
    const outputs = names.map((n) => safeProjectPath(ctx.root, `${folder}/${n}`));
    // WordCraft renders the PDF from the same document; the PNGs are only inputs of the build.
    const cwd = safeProjectPath(ctx.root, folder);
    mkdirSync(cwd, { recursive: true });
    const run = runWordcraft(compileDocx(doc), outputs, cwd);
    paginas = run.pages;
    outputs.forEach((file, i) => enforceSize(file, `${folder}/${names[i]}`, max));
    archivos.push(...outputs);
    for (const f of figures.values()) if (f.png) rmSync(f.png.path, { force: true });
  }
  return {
    archivos,
    diagramas: {
      generados: diagrams.filter((d) => d.estado === "ok").length,
      noAplican: diagrams.filter((d) => d.estado === "no-aplica").length,
    },
    paginas,
  };
}
