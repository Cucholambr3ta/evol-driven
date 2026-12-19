import { statSync } from "node:fs";
import { join } from "node:path";
import { t } from "../i18n.ts";
import type { DocFinding } from "./finding.ts";
import {
  carpetaSegura,
  crearLector,
  listarMarkdown,
  nombreSeguro,
  resolverEnRaiz,
  TOPE_DOCUMENTOS,
} from "./read.ts";
import { enlaces, lineasDeTexto } from "./markdown.ts";

export const CARPETA_GRANULAR = "docs/proyecto";
/** A domain document with less content than this only warns (without counting headings or the origin). */
export const MIN_LINEAS = 15;

const ORIGEN = /^Origen:\s*(.*?)\s*$/;
const ENCABEZADO = /^ {0,3}#{1,6}\s/;

/** The documents of `docs/proyecto/<dominio>/<subdominio>.md` and their index, traced both ways. */
export function comprobarGranular(raiz: string): DocFinding[] {
  const hallazgos: DocFinding[] = [];
  const bloqueo = (archivo: string, mensaje: string): void => {
    hallazgos.push({ archivo: nombreSeguro(archivo), mensaje, nivel: "bloqueo" });
  };
  if (!carpetaSegura(raiz, CARPETA_GRANULAR)) {
    bloqueo(CARPETA_GRANULAR, t("docs.check.unsafe_folder"));
    return hallazgos;
  }
  const leer = crearLector(raiz);
  const listado = listarMarkdown(join(raiz, CARPETA_GRANULAR));
  for (const enlace of listado.enlaces)
    bloqueo(`${CARPETA_GRANULAR}/${enlace}`, t("docs.check.symlink_skipped"));
  if (listado.excedido) {
    bloqueo(CARPETA_GRANULAR, t("docs.check.too_many", { max: TOPE_DOCUMENTOS }));
    return hallazgos;
  }

  const indice = `${CARPETA_GRANULAR}/INDEX.md`;
  const documentos = listado.archivos.filter((a) => a !== "INDEX.md" && a.includes("/"));
  for (const suelto of listado.archivos.filter((a) => a !== "INDEX.md" && !a.includes("/")))
    bloqueo(
      `${CARPETA_GRANULAR}/${suelto}`,
      t("docs.granular.loose", { folder: CARPETA_GRANULAR }),
    );

  const enlazados = new Set<string>();
  if (!listado.archivos.includes("INDEX.md")) {
    bloqueo(indice, t("docs.granular.no_index"));
  } else {
    const lectura = leer(indice);
    if (lectura.ok === false) bloqueo(indice, lectura.motivo);
    else {
      for (const { destino } of enlaces(lectura.texto)) {
        if (/^(https?|mailto):/i.test(destino)) continue;
        const r = resolverEnRaiz(raiz, CARPETA_GRANULAR, destino);
        if (!r.ok || !r.rel.startsWith(`${CARPETA_GRANULAR}/`)) {
          bloqueo(indice, t("docs.granular.bad_link", { link: nombreSeguro(destino) }));
          continue;
        }
        const dentro = r.rel.slice(CARPETA_GRANULAR.length + 1);
        if (!r.existe) bloqueo(indice, t("docs.granular.broken_link", { link: nombreSeguro(dentro) }));
        else enlazados.add(dentro);
      }
      for (const doc of documentos)
        if (!enlazados.has(doc))
          bloqueo(`${CARPETA_GRANULAR}/${doc}`, t("docs.granular.not_linked", { index: indice }));
    }
  }

  for (const doc of documentos) {
    const archivo = `${CARPETA_GRANULAR}/${doc}`;
    const lectura = leer(archivo);
    if (lectura.ok === false) {
      bloqueo(archivo, lectura.motivo);
      continue;
    }
    const lineas = lineasDeTexto(lectura.texto);
    const origen = lineas.map((l) => ORIGEN.exec(l.texto)).find((m) => m !== null);
    const valor = origen?.[1] ?? "";
    if (valor === "") bloqueo(archivo, t("docs.granular.no_origin"));
    else {
      const r = resolverEnRaiz(raiz, "", valor);
      if (!r.ok) bloqueo(archivo, t("docs.granular.origin_unresolved"));
      else if (!r.existe) bloqueo(archivo, t("docs.granular.origin_missing", { origin: nombreSeguro(r.rel) }));
      else if (!statSync(r.abs).isFile())
        bloqueo(archivo, t("docs.granular.origin_not_file", { origin: nombreSeguro(r.rel) }));
    }
    let usadoOrigen = false;
    const contenido = lineas.filter((l) => {
      if (l.texto.trim() === "" || ENCABEZADO.test(l.texto)) return false;
      if (!usadoOrigen && ORIGEN.test(l.texto)) {
        usadoOrigen = true;
        return false;
      }
      return true;
    }).length;
    if (contenido < MIN_LINEAS)
      hallazgos.push({
        archivo: nombreSeguro(archivo),
        mensaje: t("docs.granular.too_short", { count: contenido, min: MIN_LINEAS }),
        nivel: "aviso",
      });
  }
  return hallazgos;
}
