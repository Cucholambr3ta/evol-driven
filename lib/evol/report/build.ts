import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { isTestPath } from "../test-path.ts";
import { appliesIn } from "../disciplines.ts";
import { sha256 } from "../hash.ts";
import { PHASES } from "../phases.ts";
import { currentArtifacts } from "../pipeline.ts";
import { packageVersion } from "../paths.ts";
import { readLessons } from "../lessons.ts";
import { matchFiles } from "../verify.ts";
import { componentOf, groupedLinks, sourceFiles } from "../diagrams/data.ts";
import type { Diagram, DiagramInput } from "../diagrams/model.ts";
import { t } from "../i18n.ts";
import type { Block, Brand, DiagramFigure, ReportDoc } from "./model.ts";
import { oneLine } from "./model.ts";

export interface ReportInput {
  input: DiagramInput;
  diagrams: Diagram[];
  figures: Map<number, DiagramFigure>;
  /** YYYY-MM-DD, the day the report is generated. */
  date: string;
  brand: Brand;
  /** The reference sources the project allows to consult (E4b provides them); nothing is listed without them. */
  knowledge?: KnowledgeSource[];
}

/** One captured reference source, as the knowledge registry of E4b describes it. */
export interface KnowledgeSource {
  id: string;
  nombre: string;
  version: string;
  capturadoEl: string;
  licenciaSpdx: string;
  citable: boolean;
  estado: string;
}

const approvalText = (state: string): string => {
  const key = `report.approval.${state.replaceAll("-", "_")}`;
  return ["vigente", "pendiente", "obsoleta", "no-verificable", "no-integro"].includes(state) ? t(key) : state;
};

const day = (iso: string): string => iso.slice(0, 10);

function phaseRows(input: DiagramInput): string[][] {
  const done = new Map(input.data.pipeline.completadas.map((c) => [c.fase, c]));
  return PHASES.map((phase) => {
    const entry = done.get(phase);
    const state = entry
      ? entry.adoptada
        ? t("report.phase_adopted")
        : t("report.phase_completed")
      : input.data.pipeline.fase === phase
        ? t("report.phase_current")
        : t("report.phase_pending");
    return [phase, state, entry ? day(entry.en) : "—"];
  });
}

function summary(r: ReportInput): Block[] {
  const { data } = r.input;
  const { pipeline, cobertura, aprobaciones, riesgo } = data;
  const approvalState = approvalText(pipeline.aprobacion.estado);
  const done = pipeline.completadas.length;
  const integrity =
    aprobaciones.integra === null
      ? t("report.integrity.unknown")
      : aprobaciones.integra
        ? t("report.integrity.ok")
        : t("report.integrity.broken");
  const okDiagrams = r.diagrams.filter((d) => d.estado === "ok").length;

  const blocks: Block[] = [
    { t: "h1", text: t("report.s1.title") },
    {
      t: "p",
      text:
        pipeline.fase === "done"
          ? t("report.s1.done", { name: data.proyecto.nombre, count: PHASES.length })
          : t("report.s1.running", { name: data.proyecto.nombre, phase: pipeline.fase, done, count: PHASES.length, approval: approvalState }),
    },
    {
      t: "bullets",
      items: [
        t("report.s1.approvals", { count: aprobaciones.entradas.length, integrity }),
        t("report.s1.criteria", { total: cobertura.criterios.length, noScenario: cobertura.sinEscenario.length, noTest: cobertura.sinPrueba.length }),
        t("report.s1.diagrams", { ok: okDiagrams, total: r.diagrams.length }),
        riesgo.disponible
          ? t("report.s1.files", { count: riesgo.archivos.length })
          : t("report.s1.no_risk"),
      ],
    },
    { t: "h2", text: t("report.s1.blockers") },
  ];

  const blockers: string[] = [];
  for (const d of pipeline.disciplinas) {
    for (const a of d.artefactos) {
      if (a.encontrados < a.min) {
        blockers.push(
          t("report.s1.missing", { module: d.modulo, id: d.id, pattern: a.patron, found: a.encontrados, min: a.min }),
        );
      }
      if (a.pendientes > 0) {
        blockers.push(
          t("report.s1.placeholder", { module: d.modulo, id: d.id, pattern: a.patron, count: a.pendientes }),
        );
      }
    }
  }
  blocks.push(
    blockers.length > 0
      ? { t: "bullets", items: blockers }
      : {
          t: "p",
          text: t("report.s1.no_blockers"),
        },
  );

  blocks.push({ t: "h2", text: t("report.s1.risks") });
  const risky = riesgo.archivos.filter((f) => f.riesgo > 0).slice(0, 5);
  if (!riesgo.disponible) {
    blocks.push({ t: "p", text: t("report.unavailable", { reason: riesgo.motivo ?? t("report.no_reason") }) });
  } else if (risky.length === 0) {
    blocks.push({
      t: "p",
      text: t("report.s1.no_risky"),
    });
  } else {
    blocks.push({
      t: "bullets",
      items: risky.map(
        (f) =>
          t("report.s1.risky", { file: f.archivo, risk: f.riesgo, reach: f.alcance, covered: f.cubiertas, units: f.unidades }),
      ),
    });
  }
  return blocks;
}

function pipelineSection(r: ReportInput): Block[] {
  const { aprobaciones } = r.input.data;
  const blocks: Block[] = [
    { t: "h1", text: t("report.s2.title") },
    { t: "table", columns: t("report.s2.cols").split("|"), rows: phaseRows(r.input) },
  ];
  if (aprobaciones.entradas.length === 0) {
    blocks.push({ t: "p", text: t("report.s2.none") });
  } else {
    blocks.push({ t: "h2", text: t("report.s2.approvals") });
    blocks.push({
      t: "table",
      columns: t("report.s2.cols2").split("|"),
      rows: aprobaciones.entradas.map((a) => [
        String(a.seq),
        a.fase,
        a.aprobador,
        day(a.en),
        `${a.huella.slice(0, 16)}…`,
      ]),
    });
    blocks.push({
      t: "p",
      muted: true,
      text: t("report.s2.note"),
    });
  }
  return blocks;
}

function disciplinesSection(r: ReportInput): Block[] {
  const { ctx } = r.input;
  const blocks: Block[] = [{ t: "h1", text: t("report.s3.title") }];
  for (const module of ctx.config.modules) {
    blocks.push({ t: "h2", text: t("report.s3.module", { name: module.name, root: module.root }) });
    const rows = module.disciplinas.flatMap((id) => {
      const d = ctx.registry.get(id);
      if (!d) return [];
      const phases = PHASES.filter((p) => appliesIn(d, p)).join(", ");
      return [[d.id, d.nombre, d.tipo, phases, String(d.artefactos.length)]];
    });
    blocks.push({
      t: "table",
      columns: t("report.s3.cols").split("|"),
      rows,
    });
  }
  return blocks;
}

function traceabilitySection(r: ReportInput): Block[] {
  const { cobertura } = r.input.data;
  const blocks: Block[] = [{ t: "h1", text: t("report.s4.title") }];
  if (cobertura.criterios.length === 0) {
    blocks.push({
      t: "p",
      text: t("report.s4.none"),
    });
    return blocks;
  }
  blocks.push({
    t: "table",
    columns: t("report.s4.cols").split("|"),
    rows: cobertura.criterios.map((c) => [
      c.id,
      c.modulo,
      oneLine(c.texto, 70),
      String(c.escenarios.length),
      String(c.pruebas.length),
    ]),
  });
  const gaps = [
    ...cobertura.sinEscenario.map((c) => t("report.s4.no_scenario", { id: c })),
    ...cobertura.sinPrueba.map((c) => t("report.s4.no_test", { id: c })),
    ...cobertura.huerfanos.map((c) => t("report.s4.orphan", { id: c })),
  ];
  blocks.push(
    gaps.length > 0
      ? { t: "bullets", items: gaps }
      : { t: "p", text: t("report.s4.all") },
  );
  return blocks;
}

function umlSection(r: ReportInput): Block[] {
  const blocks: Block[] = [
    { t: "h1", text: t("report.s5.title") },
    {
      t: "p",
      text: t("report.s5.intro"),
    },
    {
      t: "table",
      columns: t("report.s5.cols").split("|"),
      rows: r.diagrams.map((d) => [
        String(d.numero),
        d.tipo,
        d.estado === "ok" ? t("report.s5.generated") : t("report.s5.not_applicable"),
        d.fuente,
      ]),
    },
  ];
  for (const d of r.diagrams.filter((x) => x.estado === "ok")) {
    const figure = r.figures.get(d.numero);
    if (figure) blocks.push({ t: "diagram", figure });
  }
  const missing = r.diagrams.filter((d) => d.estado === "no-aplica");
  if (missing.length > 0) {
    blocks.push({ t: "h2", text: t("report.s5.missing") });
    blocks.push({
      t: "bullets",
      items: missing.map((d) => `${d.numero}. ${d.tipo}: ${d.motivo ?? ""}`),
    });
  }
  return blocks;
}

function architectureSection(r: ReportInput): Block[] {
  const { input } = r;
  const { graph, ctx, data } = input;
  const blocks: Block[] = [{ t: "h1", text: t("report.s6.title") }];
  if (!graph) {
    blocks.push({
      t: "p",
      text: t("report.s6.no_graph"),
    });
    return blocks;
  }
  const files = sourceFiles(graph);
  const kinds = new Map<string, number>();
  for (const n of graph.nodes) {
    if (isTestPath(n.file) || n.kind === "file") continue;
    kinds.set(n.kind, (kinds.get(n.kind) ?? 0) + 1);
  }
  blocks.push({
    t: "p",
    text: t("report.s6.index", {
      count: files.length,
      kinds:
        [...kinds]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${v} ${k}`)
          .join(", ") || t("report.s6.no_symbols"),
    }),
  });

  const group = (f: string): string => componentOf(f, ctx.config);
  const sizes = new Map<string, number>();
  for (const f of files) sizes.set(group(f), (sizes.get(group(f)) ?? 0) + 1);
  const links = [...groupedLinks(graph, "IMPORTS", group).values()];
  if (sizes.size > 0) {
    blocks.push({ t: "h2", text: t("report.s6.components") });
    blocks.push({
      t: "table",
      columns: t("report.s6.cols").split("|"),
      rows: [...sizes]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, count]) => [
          name,
          String(count),
          links
            .filter((l) => l.from === name)
            .map((l) => l.to)
            .sort()
            .join(", ") || "—",
          links
            .filter((l) => l.to === name)
            .map((l) => l.from)
            .sort()
            .join(", ") || "—",
        ]),
    });
  }

  blocks.push({ t: "h2", text: t("report.s6.risk_map") });
  if (!data.riesgo.disponible) {
    blocks.push({ t: "p", text: `No disponible: ${data.riesgo.motivo ?? "sin motivo"}` });
  } else {
    blocks.push({
      t: "p",
      muted: true,
      text: t("report.s6.risk_note"),
    });
    blocks.push({
      t: "table",
      columns: t("report.s6.risk_cols").split("|"),
      rows: data.riesgo.archivos
        .slice(0, 15)
        .map((f) => [
          f.archivo,
          String(f.riesgo),
          String(f.alcance),
          `${f.cubiertas}/${f.unidades}`,
        ]),
    });
  }
  return blocks;
}

function decisionsSection(r: ReportInput): Block[] {
  const { ctx, journal } = r.input;
  const blocks: Block[] = [{ t: "h1", text: t("report.s7.title") }];

  const adrs = matchFiles("docs/adr/*.md", ctx.root).map((rel) => {
    const text = readFileSync(join(ctx.root, rel), "utf8");
    const title = /^#\s+(.+)$/m.exec(text)?.[1] ?? basename(rel);
    return `${rel}: ${oneLine(title, 100)}`;
  });
  blocks.push({ t: "h2", text: t("report.s7.adr") });
  blocks.push(
    adrs.length > 0 ? { t: "bullets", items: adrs } : { t: "p", text: t("report.s7.no_adr") },
  );

  const lessons = readLessons(ctx.root);
  blocks.push({ t: "h2", text: t("report.s7.lessons") });
  blocks.push(
    lessons.length > 0
      ? {
          t: "bullets",
          items: lessons.map(
            (l) => `${oneLine(l.titulo, 90)}${l.texto ? ` — ${oneLine(l.texto, 160)}` : ""}`,
          ),
        }
      : { t: "p", text: t("report.s7.no_lessons") },
  );

  const memory = new Map<string, number>();
  for (const e of journal) {
    if (e.type === "memory-add") {
      const kind = typeof e["tipo"] === "string" ? e["tipo"] : t("report.s7.other");
      memory.set(kind, (memory.get(kind) ?? 0) + 1);
    }
  }
  blocks.push({
    t: "p",
    muted: true,
    text: t("report.s7.memory", {
      entries:
        memory.size === 0
          ? t("report.s7.memory_none")
          : [...memory].map(([k, v]) => t("report.s7.memory_kind", { count: v, kind: k })).join(", "),
    }),
  });
  return blocks;
}

/**
 * The third-party documentation the project's agents may consult. Only listed when the project turns
 * it on; a «uso privado» source is named but marked as not quotable.
 */
function knowledgeBlocks(r: ReportInput): Block[] {
  const knowledge = r.input.ctx.config.knowledge;
  if (knowledge?.activo !== true) return [];
  const sources = r.knowledge ?? [];
  const chosen = knowledge.fuentes ?? sources.map((s) => s.id);
  const rows = chosen
    .flatMap((id) => {
      const s = sources.find((x) => x.id === id);
      return s?.estado === "revisada" ? [s] : [];
    })
    .map((s) => [s.nombre, s.version, day(s.capturadoEl), s.licenciaSpdx, s.citable ? t("report.k.yes") : t("report.k.no")]);
  if (rows.length === 0) return [];
  return [
    { t: "h2", text: t("report.k.title") },
    {
      t: "table",
      columns: t("report.k.cols").split("|"),
      rows,
    },
  ];
}

function annexSection(r: ReportInput): Block[] {
  const { ctx } = r.input;
  const blocks: Block[] = [{ t: "h1", text: t("report.s8.title") }];
  blocks.push({ t: "h2", text: t("report.s8.inventory") });
  if (ctx.state.currentPhase === "done") {
    blocks.push({ t: "p", text: t("report.s8.done") });
  } else {
    const artifacts = Object.entries(currentArtifacts(ctx, ctx.state.currentPhase)).sort(
      ([a], [b]) => a.localeCompare(b),
    );
    blocks.push({
      t: "table",
      columns: t("report.s8.cols").split("|"),
      rows: artifacts.map(([path, hash]) => [path, `${hash.slice(0, 32)}…`]),
    });
  }
  const diagrams = r.diagrams.filter((d) => d.svg !== null);
  if (diagrams.length > 0) {
    blocks.push({ t: "h2", text: t("report.s8.diagram_files") });
    blocks.push({
      t: "table",
      columns: t("report.s8.diagram_cols").split("|"),
      rows: diagrams.map((d) => [`${d.numero}. ${d.tipo}`, `${sha256(d.svg ?? "").slice(0, 32)}…`]),
    });
  }
  blocks.push(...knowledgeBlocks(r));
  blocks.push({
    t: "p",
    muted: true,
    text: t("report.s8.generated", { version: packageVersion(), date: r.date }),
  });
  return blocks;
}

export function buildReport(r: ReportInput): ReportDoc {
  const { data } = r.input;
  const state =
    data.pipeline.fase === "done"
      ? t("report.cover.finished")
      : approvalText(data.pipeline.aprobacion.estado);
  const blocks: Block[] = [
    {
      t: "cover",
      brand: r.brand.name,
      title: t("report.cover.title"),
      subtitle: data.proyecto.nombre,
      lines: [
        t("report.cover.phase", { phase: data.pipeline.fase === "done" ? t("report.cover.finished") : data.pipeline.fase }),
        t("report.cover.state", { state }),
        t("report.cover.date", { date: r.date }),
        `evol-driven ${data.evol.version}`,
      ],
    },
    { t: "pagebreak" },
    { t: "toc" },
    { t: "pagebreak" },
    ...summary(r),
    ...pipelineSection(r),
    ...disciplinesSection(r),
    ...traceabilitySection(r),
    { t: "pagebreak" },
    ...umlSection(r),
    { t: "pagebreak" },
    ...architectureSection(r),
    ...decisionsSection(r),
    ...annexSection(r),
  ];
  return {
    title: t("report.cover.title_full", { name: data.proyecto.nombre }),
    project: data.proyecto.nombre,
    brand: r.brand,
    date: r.date,
    blocks,
  };
}
