import type { PipelineContext } from "../pipeline.ts";
import {
  activityDiagram,
  communicationDiagram,
  interactionOverviewDiagram,
  sequenceDiagram,
  stateMachineDiagram,
  timingDiagram,
  useCaseDiagram,
} from "./behavior.ts";
import { collectInput } from "./data.ts";
import type { GraphProvider } from "./data.ts";
import { DIAGRAM_ORDER } from "./model.ts";
import type { Diagram, DiagramInput, DiagramOptions } from "./model.ts";
import {
  classDiagram,
  componentDiagram,
  compositeDiagram,
  deploymentDiagram,
  objectDiagram,
  packageDiagram,
  profileDiagram,
} from "./structural.ts";

const GENERATORS: Record<number, (input: DiagramInput) => Diagram> = {
  1: classDiagram,
  2: objectDiagram,
  3: componentDiagram,
  4: compositeDiagram,
  5: packageDiagram,
  6: deploymentDiagram,
  7: profileDiagram,
  8: useCaseDiagram,
  9: activityDiagram,
  10: stateMachineDiagram,
  11: sequenceDiagram,
  12: communicationDiagram,
  13: timingDiagram,
  14: interactionOverviewDiagram,
};

export const DIAGRAM_COUNT = DIAGRAM_ORDER.length;

/** Generates the diagrams (all, or the numbers in `only`) from data already collected. */
export function generateFromInput(input: DiagramInput, only?: number[]): Diagram[] {
  const wanted = only ?? DIAGRAM_ORDER.map((_, i) => i + 1);
  return wanted.flatMap((n) => {
    const generate = GENERATORS[n];
    return generate ? [generate(input)] : [];
  });
}

/** Generates the diagrams (all, or the numbers in `only`) from the project's real data. */
export function generateDiagrams(
  ctx: PipelineContext,
  options: DiagramOptions & { only?: number[]; graph?: GraphProvider } = {},
): Diagram[] {
  return generateFromInput(collectInput(ctx, options, options.graph), options.only);
}

export function diagramFileName(d: Diagram): string {
  return `${String(d.numero).padStart(2, "0")}-${d.clave}.svg`;
}

export type { Diagram, DiagramInput, DiagramOptions } from "./model.ts";
