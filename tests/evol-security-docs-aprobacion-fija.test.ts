import fs from "node:fs";
import * as nodeModule from "node:module";
import { join, relative } from "node:path";
import { describe, expect, it, tempDir, writeValidArtifacts } from "./evol-e4c-support.ts";
import { comprobarParte } from "../lib/evol/docs/check.ts";
import { loadDisciplines } from "../lib/evol/disciplines.ts";
import { matchFiles } from "../lib/evol/verify.ts";

const registro = loadDisciplines();

// everything a checker reads goes through `openSync` (via its reader): note each path it opens while `leidos` is recording
const abrir = fs.openSync;
let grabando: string[] | undefined;
function observar<T>(fn: () => T): string[] {
  const leidos: string[] = [];
  grabando = leidos;
  (fs as { openSync: unknown }).openSync = (ruta: unknown, ...resto: unknown[]) => {
    if (grabando && typeof ruta === "string") grabando.push(ruta);
    return (abrir as (...a: unknown[]) => number)(ruta, ...resto);
  };
  nodeModule.syncBuiltinESMExports();
  try {
    fn();
  } finally {
    grabando = undefined;
    (fs as { openSync: unknown }).openSync = abrir;
    nodeModule.syncBuiltinESMExports();
  }
  return leidos;
}

describe("todo lo que lee un comprobador es un artefacto de su disciplina (CA-150, CA-157, CA-161, CA-167)", () => {
  // la aprobación fija el contenido de los artefactos: lo que un comprobador lee y no lo es podría
  // cambiar después de aprobar sin que la aprobación se invalide
  const conDocumentos = registro
    .all()
    .flatMap((d) => d.verificaciones.flatMap((v) => (v.tipo === "documentos" ? [[d.id, v.comprobacion] as const] : [])));

  it("hay una disciplina por cada parte que se puede comprobar", () => {
    expect(conDocumentos.map(([, parte]) => parte).sort()).toEqual(["evidencia", "granular", "requisitos", "sprints"]);
  });

  for (const [id, parte] of conDocumentos) {
    it(`${id}: lo que lee «${parte}» está entre sus artefactos o entre los de SDD`, () => {
      const root = tempDir();
      writeValidArtifacts(root, id);

      const leidos = observar(() => comprobarParte(parte, root)).filter((r) => r.startsWith(root));

      const permitidos = new Set([id, "SDD"].flatMap((d) => (registro.get(d)?.artefactos ?? []).flatMap((a) => matchFiles(a.patron, root))));
      expect(leidos.length).toBeGreaterThan(0);
      for (const ruta of leidos) {
        const rel = relative(root, ruta).replaceAll("\\", "/");
        expect(permitidos.has(rel), `${id} lee ${rel}, que no es un artefacto suyo`).toBe(true);
      }
    });
  }
});
