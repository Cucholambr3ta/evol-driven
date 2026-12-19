import { lstatSync } from "node:fs";
import { join } from "node:path";
import { t } from "../i18n.ts";
import { comprobarEvidencia, CARPETA_EVIDENCIA } from "./evidence.ts";
import { comprobarGranular, CARPETA_GRANULAR } from "./granular.ts";
import type { DocFinding } from "./finding.ts";
import { comprobarRequisitos, CARPETA_REQUISITOS } from "./requirements.ts";
import { comprobarSprints, CARPETA_SPRINTS } from "./sprints.ts";

export type { DocFinding } from "./finding.ts";

/** The parts of the documentation a check can look at, each in a folder of its own. */
export const PARTES = ["granular", "requisitos", "evidencia", "sprints"] as const;
export type Parte = (typeof PARTES)[number];

const PARTE: Record<Parte, { carpeta: string; comprobar: (raiz: string) => DocFinding[] }> = {
  granular: { carpeta: CARPETA_GRANULAR, comprobar: comprobarGranular },
  requisitos: { carpeta: CARPETA_REQUISITOS, comprobar: comprobarRequisitos },
  evidencia: { carpeta: CARPETA_EVIDENCIA, comprobar: (raiz) => comprobarEvidencia(raiz) },
  sprints: { carpeta: CARPETA_SPRINTS, comprobar: comprobarSprints },
};

function existe(ruta: string): boolean {
  try {
    lstatSync(ruta);
    return true;
  } catch {
    return false;
  }
}

/** Checks one part of the documentation of a module; a part whose folder is not there has nothing to check. */
export function comprobarParte(parte: Parte, raiz: string): DocFinding[] {
  const { carpeta, comprobar } = PARTE[parte];
  return existe(join(raiz, carpeta)) ? acotar(comprobar(raiz)) : [];
}

export interface ResultadoDocs {
  /** The parts that had a folder to check. */
  partes: Parte[];
  hallazgos: DocFinding[];
}

/** The most findings a part reports: a hostile document could otherwise make thousands. */
export const MAX_HALLAZGOS = 200;

function acotar(hallazgos: DocFinding[]): DocFinding[] {
  if (hallazgos.length <= MAX_HALLAZGOS) return hallazgos;
  return [
    ...hallazgos.slice(0, MAX_HALLAZGOS),
    {
      archivo: "-",
      mensaje: t("docs.check.more", { count: hallazgos.length - MAX_HALLAZGOS, shown: MAX_HALLAZGOS }),
      nivel: "bloqueo",
    },
  ];
}

export function comprobarDocs(raiz: string, elegidas: readonly Parte[] = PARTES): ResultadoDocs {
  const partes = elegidas.filter((p) => existe(join(raiz, PARTE[p].carpeta)));
  return {
    partes: [...partes],
    hallazgos: partes.flatMap((p) => acotar(PARTE[p].comprobar(raiz))),
  };
}
