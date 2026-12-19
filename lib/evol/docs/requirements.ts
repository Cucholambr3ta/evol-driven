import { t } from "../i18n.ts";
import type { DocFinding } from "./finding.ts";
import { crearLector, nombreSeguro } from "./read.ts";
import { encabezados, normalizar, secciones, tablas } from "./markdown.ts";

export const CARPETA_REQUISITOS = "docs/requisitos";

const COLUMNAS_NFR = ["id", "requisito", "metrica", "umbral", "validacion"] as const;
const FALTA_NFR: Record<string, string> = {
  requisito: "docs.req.missing_requirement",
  metrica: "docs.req.missing_metric",
  umbral: "docs.req.missing_threshold",
  validacion: "docs.req.missing_validation",
};
const CAMPOS_LIMITACION: [string, string][] = [
  ["razon", "Razón"],
  ["impacto", "Impacto"],
  ["roadmap", "Roadmap"],
];

type Aviso = (archivo: string, mensaje: string) => void;

function noFuncionales(archivo: string, texto: string, bloqueo: Aviso): void {
  const todas = tablas(texto);
  if (todas.length === 0) return bloqueo(archivo, t("docs.req.no_table"));
  const tabla = todas.find((t) => COLUMNAS_NFR.every((c) => t.cabeceras.includes(c)));
  if (!tabla)
    return bloqueo(archivo, t("docs.req.bad_columns"));
  const vistos = new Set<string>();
  for (const fila of tabla.filas) {
    const id = (fila.celdas["id"] ?? "").toUpperCase();
    if (!/^NFR-\d{1,6}$/.test(id)) {
      bloqueo(archivo, t("docs.check.bad_id_line", { line: fila.linea }));
      continue;
    }
    if (vistos.has(id)) bloqueo(archivo, t("docs.req.repeated_m", { id }));
    vistos.add(id);
    for (const [columna, clave] of Object.entries(FALTA_NFR))
      if ((fila.celdas[columna] ?? "").trim() === "") bloqueo(archivo, t(clave, { id }));
  }
}

function limitaciones(archivo: string, texto: string, bloqueo: Aviso): void {
  const titulos = encabezados(texto);
  const padre = titulos.find((h) => normalizar(h.titulo) === "limitaciones conocidas");
  if (!padre) return bloqueo(archivo, t("docs.req.no_limitations"));
  const fin =
    titulos.find((h) => h.linea > padre.linea && h.nivel <= padre.nivel)?.linea ?? Infinity;
  const vistas = new Set<string>();
  for (const s of secciones(texto, padre.nivel + 1)) {
    if (s.linea < padre.linea || s.linea > fin) continue;
    const id = /^L(\d{1,6})(?!\w)/i.exec(s.titulo)?.[0]?.toUpperCase() ?? "";
    if (id === "") {
      bloqueo(archivo, t("docs.check.bad_id_line", { line: s.linea }));
      continue;
    }
    if (vistas.has(id)) bloqueo(archivo, t("docs.evidence.repeated", { id }));
    vistas.add(id);
    const campos = new Map<string, string>();
    for (const linea of s.lineas) {
      const m = /^\s*([^:]{1,30}):\s*(.*)$/.exec(linea);
      if (m?.[1]) campos.set(normalizar(m[1]), (m[2] ?? "").trim());
    }
    for (const [clave, etiqueta] of CAMPOS_LIMITACION)
      if ((campos.get(clave) ?? "") === "") bloqueo(archivo, t("docs.req.missing_field", { id, field: etiqueta }));
  }
}

function glosario(archivo: string, texto: string, bloqueo: Aviso): void {
  const vistos = new Set<string>();
  for (const s of secciones(texto, 3)) {
    const clave = normalizar(s.titulo);
    if (vistos.has(clave)) bloqueo(archivo, t("docs.req.repeated_term", { term: nombreSeguro(s.titulo) }));
    vistos.add(clave);
  }
}

/** The non-functional requirements, the known limitations and the glossary of `docs/requisitos`. */
export function comprobarRequisitos(raiz: string): DocFinding[] {
  const hallazgos: DocFinding[] = [];
  const leer = crearLector(raiz);
  const partes: [string, (a: string, t: string, b: Aviso) => void][] = [
    ["NO_FUNCIONALES.md", noFuncionales],
    ["RESTRICCIONES.md", limitaciones],
    ["GLOSARIO.md", glosario],
  ];
  for (const [nombre, comprobar] of partes) {
    const archivo = `${CARPETA_REQUISITOS}/${nombre}`;
    const bloqueo: Aviso = (a, mensaje) =>
      hallazgos.push({ archivo: nombreSeguro(a), mensaje, nivel: "bloqueo" });
    const lectura = leer(archivo);
    if (lectura.ok === false) {
      // a missing file is the discipline's artifact to report; an unreadable one is ours
      if (lectura.codigo !== "inaccesible") bloqueo(archivo, lectura.motivo);
      continue;
    }
    comprobar(archivo, lectura.texto, bloqueo);
  }
  return hallazgos;
}
