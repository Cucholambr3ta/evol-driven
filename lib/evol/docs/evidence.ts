import { readdirSync } from "node:fs";
import { join } from "node:path";
import { t } from "../i18n.ts";
import type { DocFinding } from "./finding.ts";
import {
  carpetaSegura,
  crearLector,
  listarMarkdown,
  nombreSeguro,
  TOPE_DOCUMENTOS,
} from "./read.ts";
import { lineasDeTexto, normalizar, tablas } from "./markdown.ts";

export const CARPETA_EVIDENCIA = "investigacion";

/** Today's date as `AAAA-MM-DD` in the local time zone and in UTC. */
export interface Hoy {
  local: string;
  utc: string;
}

export function fechasDeHoy(ahora: Date = new Date()): Hoy {
  const dos = (n: number): string => String(n).padStart(2, "0");
  return {
    local: `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}`,
    utc: ahora.toISOString().slice(0, 10),
  };
}

const COLUMNAS = ["id", "fuente", "consultada", "clasificacion", "afirma"];
const CLASIFICACIONES = new Set(["hecho", "supuesto", "contradiccion"]);

function fechaReal(texto: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return false;
  const f = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return f.toISOString().slice(0, 10) === texto;
}

/**
 * The research dossiers of `investigacion/<tema>/`: each topic has an evidence index (every source
 * with an id, a consultation date and a classification) and every `[E-n]` citation in the topic's
 * documents has to be one of its sources. A source nobody cites only warns.
 */
export function comprobarEvidencia(raiz: string, hoy: Hoy = fechasDeHoy()): DocFinding[] {
  const hallazgos: DocFinding[] = [];
  const bloqueo = (archivo: string, mensaje: string): void => {
    hallazgos.push({ archivo: nombreSeguro(archivo), mensaje, nivel: "bloqueo" });
  };
  if (!carpetaSegura(raiz, CARPETA_EVIDENCIA)) {
    bloqueo(CARPETA_EVIDENCIA, t("docs.check.unsafe_folder"));
    return hallazgos;
  }
  const leer = crearLector(raiz);
  let temas: string[];
  try {
    temas = readdirSync(join(raiz, CARPETA_EVIDENCIA), { withFileTypes: true })
      .filter((e) => e.isDirectory() || e.isSymbolicLink())
      .map((e) => e.name)
      .sort();
  } catch {
    return hallazgos;
  }
  for (const tema of temas) {
    const carpeta = `${CARPETA_EVIDENCIA}/${tema}`;
    if (!carpetaSegura(raiz, carpeta)) {
      bloqueo(carpeta, t("docs.check.symlink_skipped"));
      continue;
    }
    const listado = listarMarkdown(join(raiz, carpeta));
    for (const enlace of listado.enlaces)
      bloqueo(`${carpeta}/${enlace}`, t("docs.check.symlink_skipped"));
    if (listado.excedido) {
      bloqueo(carpeta, t("docs.check.too_many", { max: TOPE_DOCUMENTOS }));
      continue;
    }
    if (listado.archivos.length === 0) continue;
    const esperado = `${tema}-evidence-index.md`;
    const otros = listado.archivos.filter(
      (a) => !a.includes("/") && a.endsWith("-evidence-index.md") && a !== esperado,
    );
    if (!listado.archivos.includes(esperado)) {
      bloqueo(
        carpeta,
        t("docs.evidence.no_index", {
          expected: nombreSeguro(esperado),
          other: otros.length > 0 ? t("docs.evidence.other_name", { name: nombreSeguro(otros[0] ?? "") }) : "",
        }),
      );
      continue;
    }
    if (otros.length > 0) {
      bloqueo(carpeta, t("docs.evidence.many_indexes"));
      continue;
    }
    const indice = `${carpeta}/${esperado}`;
    const lecturaIndice = leer(indice);
    if (lecturaIndice.ok === false) {
      bloqueo(indice, lecturaIndice.motivo);
      continue;
    }
    const todas = tablas(lecturaIndice.texto);
    const tabla = todas.find((t) => COLUMNAS.every((c) => t.cabeceras.includes(c)));
    if (todas.length === 0) {
      bloqueo(indice, t("docs.evidence.no_table"));
      continue;
    }
    if (!tabla) {
      bloqueo(indice, t("docs.evidence.bad_columns"));
      continue;
    }
    const fuentes = new Set<string>();
    for (const f of tabla.filas) {
      const id = (f.celdas["id"] ?? "").toUpperCase();
      if (!/^E-\d{1,6}$/.test(id)) {
        bloqueo(indice, t("docs.check.bad_id_line", { line: f.linea }));
        continue;
      }
      if (fuentes.has(id)) bloqueo(indice, t("docs.evidence.repeated", { id }));
      fuentes.add(id);
      if ((f.celdas["fuente"] ?? "") === "") bloqueo(indice, t("docs.evidence.no_source", { id }));
      const fecha = f.celdas["consultada"] ?? "";
      if (fecha === "") bloqueo(indice, t("docs.evidence.no_date", { id }));
      else if (!fechaReal(fecha))
        bloqueo(indice, t("docs.evidence.bad_date", { id }));
      else if (fecha > hoy.local && fecha > hoy.utc)
        bloqueo(indice, t("docs.evidence.future_date", { id }));
      const clase = f.celdas["clasificacion"] ?? "";
      if (clase === "") bloqueo(indice, t("docs.evidence.no_class", { id }));
      else if (!CLASIFICACIONES.has(normalizar(clase)))
        bloqueo(indice, t("docs.evidence.bad_class", { id }));
    }
    const citadas = new Set<string>();
    for (const rel of listado.archivos) {
      const archivo = `${carpeta}/${rel}`;
      if (archivo === indice) continue;
      const lectura = leer(archivo);
      if (lectura.ok === false) {
        bloqueo(archivo, lectura.motivo);
        continue;
      }
      const avisadas = new Set<string>();
      for (const { n, texto } of lineasDeTexto(lectura.texto)) {
        for (const m of texto.matchAll(/\[E-(\d+)\]/gi)) {
          const digitos = m[1] ?? "";
          if (digitos.length > 6) {
            bloqueo(archivo, t("docs.check.bad_id_line", { line: n }));
            continue;
          }
          const id = `E-${digitos}`;
          citadas.add(id);
          if (!fuentes.has(id) && !avisadas.has(id)) {
            avisadas.add(id);
            bloqueo(archivo, t("docs.evidence.citation_without_source", { id }));
          }
        }
      }
    }
    for (const id of [...fuentes].sort())
      if (!citadas.has(id))
        hallazgos.push({
          archivo: nombreSeguro(indice),
          mensaje: t("docs.evidence.unused", { id }),
          nivel: "aviso",
        });
  }
  return hallazgos;
}
