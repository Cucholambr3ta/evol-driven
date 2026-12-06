import { lstatSync } from "node:fs";
import { join } from "node:path";
import { Type, type Static } from "typebox";
import Value from "typebox/value";
import { t } from "../i18n.ts";
import type { DocFinding } from "./finding.ts";
import { crearLector, nombreSeguro } from "./read.ts";
import { lineasDeTexto } from "./markdown.ts";

export const CARPETA_SPRINTS = "docs/sprints";
export const INDICE_SPRINTS = `${CARPETA_SPRINTS}/INDEX.json`;
export const MAX_SPRINTS = 200;
export const MAX_HISTORIAS = 200;

const DOCUMENTOS_HISTORIA = [
  "propuesta.md",
  "requisitos-escenarios.md",
  "escenario-tecnico.md",
  "checklist-tareas.md",
] as const;
const NOMBRES_RESERVADOS = new Set(["__proto__", "constructor", "prototype"]);

// the ids end up in paths: only a safe segment is accepted, and the names that mean something to
// an object are refused (below, after the schema) so a hostile index can never reach a prototype
const IdSprint = Type.String({ pattern: "^[A-Za-z0-9_-]{1,40}$" });
const IdHistoria = Type.String({ pattern: "^HU-[0-9]{1,6}$" });

const IndiceSchema = Type.Object(
  {
    sprints: Type.Array(
      Type.Object(
        {
          id: IdSprint,
          titulo: Type.String({ maxLength: 200 }),
          historias: Type.Array(IdHistoria, { maxItems: MAX_HISTORIAS }),
        },
        { additionalProperties: false },
      ),
      { maxItems: MAX_SPRINTS },
    ),
  },
  { additionalProperties: false },
);

export interface EstadoSprint {
  id: string;
  titulo: string;
  hechas: number;
  total: number;
  /** Every task of the sprint is marked, and there is at least one. */
  cerrado: boolean;
}

export interface AnalisisSprints {
  estados: EstadoSprint[];
  hallazgos: DocFinding[];
}

function existe(ruta: string): boolean {
  try {
    lstatSync(ruta);
    return true;
  } catch {
    return false;
  }
}

/** Counts the `- [ ]` and `- [x]` items outside code blocks. */
function contarTareas(texto: string): { hechas: number; total: number } {
  let hechas = 0;
  let total = 0;
  for (const { texto: linea } of lineasDeTexto(texto)) {
    const m = /^ {0,3}- \[([ xX])\]/.exec(linea);
    if (!m) continue;
    total++;
    if (m[1] !== " ") hechas++;
  }
  return { hechas, total };
}

/**
 * The sprints of `docs/sprints/INDEX.json`: each story has to exist with its four documents, the
 * checklists give the progress, and a sprint with every task marked is closed and has to leave its
 * lessons and its memory. An open sprint writes them but does not have to have them yet.
 */
export function analizarSprints(raiz: string): AnalisisSprints {
  const hallazgos: DocFinding[] = [];
  const bloqueo = (archivo: string, mensaje: string): void => {
    hallazgos.push({ archivo: nombreSeguro(archivo), mensaje, nivel: "bloqueo" });
  };
  const leer = crearLector(raiz);
  const lectura = leer(INDICE_SPRINTS);
  if (lectura.ok === false) {
    if (existe(join(raiz, INDICE_SPRINTS))) bloqueo(INDICE_SPRINTS, lectura.motivo);
    else bloqueo(CARPETA_SPRINTS, t("docs.sprints.no_index"));
    return { estados: [], hallazgos };
  }
  let datos: unknown;
  try {
    datos = JSON.parse(lectura.texto);
  } catch {
    bloqueo(INDICE_SPRINTS, t("docs.sprints.not_json"));
    return { estados: [], hallazgos };
  }
  let indice: Static<typeof IndiceSchema> | undefined;
  if (Value.Check(IndiceSchema, datos)) {
    indice = datos;
    if (indice.sprints.some((s) => NOMBRES_RESERVADOS.has(s.id))) {
      bloqueo(INDICE_SPRINTS, t("docs.sprints.bad_format", { where: t("docs.sprints.where", { path: "sprints.id" }) }));
      return { estados: [], hallazgos };
    }
  } else {
    const donde = [...Value.Errors(IndiceSchema, datos)][0]?.instancePath.replace(/^\//, "").split("/").join(".") ?? "";
    bloqueo(INDICE_SPRINTS, t("docs.sprints.bad_format", { where: donde ? t("docs.sprints.where", { path: donde }) : "" }));
    return { estados: [], hallazgos };
  }

  // each story is read once however many sprints (or repetitions) name it; null is a story that is not there
  const historias = new Map<string, { hechas: number; total: number } | null>();
  const leerHistoria = (historia: string): { hechas: number; total: number } | null => {
    const carpeta = `docs/historias/${historia}`;
    if (!existe(join(raiz, carpeta))) return null;
    let tareas = { hechas: 0, total: 0 };
    for (const nombre of DOCUMENTOS_HISTORIA) {
      const doc = leer(`${carpeta}/${nombre}`);
      if (doc.ok === false) {
        bloqueo(`${carpeta}/${nombre}`, doc.motivo);
        continue;
      }
      if (nombre === "checklist-tareas.md") tareas = contarTareas(doc.texto);
    }
    return tareas;
  };
  const estados: EstadoSprint[] = [];
  const vistos = new Map<string, true>();
  for (const sprint of indice.sprints) {
    const clave = sprint.id.toLowerCase();
    if (vistos.has(clave)) {
      bloqueo(INDICE_SPRINTS, t("docs.sprints.repeated_id", { id: sprint.id }));
      continue;
    }
    vistos.set(clave, true);
    let hechas = 0;
    let total = 0;
    for (const historia of new Set(sprint.historias)) {
      let tareas = historias.get(historia);
      if (tareas === undefined) {
        tareas = leerHistoria(historia);
        historias.set(historia, tareas);
      }
      if (tareas === null) {
        bloqueo(INDICE_SPRINTS, t("docs.sprints.no_story", { id: sprint.id, story: historia }));
        continue;
      }
      hechas += tareas.hechas;
      total += tareas.total;
    }
    const cerrado = total > 0 && hechas === total;
    estados.push({ id: sprint.id, titulo: nombreSeguro(sprint.titulo), hechas, total, cerrado });
    if (!cerrado) continue;
    const faltan = ["lecciones.md", "memoria.md"].filter(
      (n) => !leer(`${CARPETA_SPRINTS}/${sprint.id}/${n}`).ok,
    );
    if (faltan.length > 0)
      bloqueo(
        `${CARPETA_SPRINTS}/${sprint.id}`,
        t("docs.sprints.incomplete", { id: sprint.id, missing: faltan.join(t("docs.sprints.and")) }),
      );
  }
  return { estados, hallazgos };
}

export function comprobarSprints(raiz: string): DocFinding[] {
  return analizarSprints(raiz).hallazgos;
}
