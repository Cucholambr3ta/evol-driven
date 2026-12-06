// The sprints of `docs/sprints/INDEX.json`: each story has to exist with its four documents, the checklists give the
// progress, and a sprint with every task marked is closed and has to leave its lessons and its memory. An open sprint
// writes them but does not have to have them yet.
//
// The documentation stage (E4c) owns the shared document reader and Markdown helpers; this module carries the few it
// needs (a read that never follows links and stays inside the module root, and fence-aware line splitting) so the
// two stages can land independently. When both are merged the duplicates should be replaced by the common ones.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { Type, type Static } from "typebox";
import Value from "typebox/value";
import type { Params } from "../i18n/index.ts";

export const CARPETA_SPRINTS = "docs/sprints";
export const INDICE_SPRINTS = `${CARPETA_SPRINTS}/INDEX.json`;
export const MAX_SPRINTS = 200;
export const MAX_HISTORIAS = 200;
const TOPE_ARCHIVO = 1024 * 1024;
const TOPE_TOTAL = 5 * 1024 * 1024;
const MAX_LINEA = 8192;

const DOCUMENTOS_HISTORIA = ["propuesta.md", "requisitos-escenarios.md", "escenario-tecnico.md", "checklist-tareas.md"] as const;
const NOMBRES_RESERVADOS = new Set(["__proto__", "constructor", "prototype"]);

// the ids end up in paths: only a safe segment is accepted, and the names that mean something to an object are refused
const IndiceSchema = Type.Object(
	{
		sprints: Type.Array(
			Type.Object(
				{
					id: Type.String({ pattern: "^[A-Za-z0-9_-]{1,40}$" }),
					titulo: Type.String({ maxLength: 200 }),
					historias: Type.Array(Type.String({ pattern: "^HU-[0-9]{1,6}$" }), { maxItems: MAX_HISTORIAS }),
				},
				{ additionalProperties: false },
			),
			{ maxItems: MAX_SPRINTS },
		),
	},
	{ additionalProperties: false },
);

export interface SprintFinding {
	archivo: string;
	/** Catalog key and parameters; `nivel` is always a block today. */
	codigo: string;
	params?: Params;
	nivel: "bloqueo" | "aviso";
}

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
	hallazgos: SprintFinding[];
}

type Lectura = { ok: true; texto: string } | { ok: false; codigo: string; params?: Params };

function existe(ruta: string): boolean {
	try {
		lstatSync(ruta);
		return true;
	} catch {
		return false;
	}
}

// the escape sequences of a terminal are made of control characters: that is what this matches
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
const NO_MOSTRABLE = /[\p{Cc}؜‎‏‪-‮⁦-⁩]/gu;

/** A name taken from a document or a file as it may appear in a message: no escapes, no control characters, at most 80. */
export function nombreSeguro(nombre: string): string {
	const caracteres = [...nombre.replace(ANSI, "").replace(NO_MOSTRABLE, "?")];
	return caracteres.length <= 80 ? caracteres.join("") : `${caracteres.slice(0, 79).join("")}…`;
}

function motivo(error: unknown): Lectura {
	switch ((error as NodeJS.ErrnoException).code) {
		case "ELOOP":
			return { ok: false, codigo: "sprints.read.symlink" };
		case "EACCES":
		case "EPERM":
			return { ok: false, codigo: "sprints.read.denied" };
		default:
			return { ok: false, codigo: "sprints.read.missing" };
	}
}

/** Reads a document without following a symbolic link, only a regular file, at most `TOPE_ARCHIVO` bytes. */
function leerDocumento(ruta: string): Lectura {
	let fd: number;
	try {
		fd = openSync(ruta, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	} catch (error) {
		return motivo(error);
	}
	try {
		if (!fstatSync(fd).isFile()) return { ok: false, codigo: "sprints.read.not_regular" };
		const buffer = Buffer.alloc(TOPE_ARCHIVO + 1);
		let leidos = 0;
		while (leidos < buffer.length) {
			const n = readSync(fd, buffer, leidos, buffer.length - leidos, null);
			if (n === 0) break;
			leidos += n;
		}
		if (leidos > TOPE_ARCHIVO) return { ok: false, codigo: "sprints.read.too_big", params: { max: TOPE_ARCHIVO } };
		return { ok: true, texto: new TextDecoder("utf-8").decode(buffer.subarray(0, leidos)) };
	} catch (error) {
		return motivo(error);
	} finally {
		closeSync(fd);
	}
}

/** `rel` resolved inside `raiz`: no `..`, no absolute path, and the nearest existing ancestor must really be inside. */
function dentroDeRaiz(raiz: string, rel: string): string | null {
	if (rel === "" || /\p{Cc}/u.test(rel) || rel.startsWith("/") || rel.split("/").includes("..")) return null;
	const abs = resolve(raiz, rel);
	if (relative(raiz, abs).startsWith("..")) return null;
	try {
		const raizReal = realpathSync(raiz);
		let ancestro = abs;
		for (;;) {
			try {
				lstatSync(ancestro);
				break;
			} catch {
				const padre = dirname(ancestro);
				if (padre === ancestro) return null;
				ancestro = padre;
			}
		}
		const real = realpathSync(ancestro);
		return real === raizReal || real.startsWith(raizReal + sep) ? abs : null;
	} catch {
		return null;
	}
}

function crearLector(raiz: string): (rel: string) => Lectura {
	let leidos = 0;
	return (rel) => {
		if (leidos >= TOPE_TOTAL) return { ok: false, codigo: "sprints.read.total_cap", params: { max: TOPE_TOTAL } };
		const abs = dentroDeRaiz(raiz, rel);
		if (abs === null) return { ok: false, codigo: "sprints.read.outside" };
		const lectura = leerDocumento(abs);
		if ("texto" in lectura) leidos += Buffer.byteLength(lectura.texto);
		return lectura;
	};
}

const VALLA = /^ {0,3}(`{3,}|~{3,})/;

/** The lines outside fenced code blocks; an unclosed fence hides the rest of the text. */
function lineasDeTexto(md: string): string[] {
	const salida: string[] = [];
	let valla: { caracter: string; largo: number } | null = null;
	for (const completo of md.split(/\r?\n/)) {
		const texto = completo.length > MAX_LINEA ? completo.slice(0, MAX_LINEA) : completo;
		const abre = VALLA.exec(texto);
		if (valla) {
			if (new RegExp(`^ {0,3}${valla.caracter}{${valla.largo},}\\s*$`).test(texto)) valla = null;
			continue;
		}
		if (abre?.[1]) {
			valla = { caracter: abre[1].charAt(0) === "`" ? "`" : "~", largo: abre[1].length };
			continue;
		}
		salida.push(texto);
	}
	return salida;
}

/** Counts the `- [ ]` and `- [x]` items outside code blocks. */
function contarTareas(texto: string): { hechas: number; total: number } {
	let hechas = 0;
	let total = 0;
	for (const linea of lineasDeTexto(texto)) {
		const m = /^ {0,3}- \[([ xX])\]/.exec(linea);
		if (!m) continue;
		total++;
		if (m[1] !== " ") hechas++;
	}
	return { hechas, total };
}

export function analizarSprints(raiz: string): AnalisisSprints {
	const hallazgos: SprintFinding[] = [];
	const bloqueo = (archivo: string, codigo: string, params?: Params): void => {
		hallazgos.push({ archivo: nombreSeguro(archivo), codigo, ...(params ? { params } : {}), nivel: "bloqueo" });
	};
	const leer = crearLector(raiz);
	const lectura = leer(INDICE_SPRINTS);
	if ("codigo" in lectura) {
		if (existe(join(raiz, INDICE_SPRINTS))) bloqueo(INDICE_SPRINTS, lectura.codigo, lectura.params);
		else bloqueo(CARPETA_SPRINTS, "sprints.index_missing");
		return { estados: [], hallazgos };
	}
	let datos: unknown;
	try {
		datos = JSON.parse(lectura.texto);
	} catch {
		bloqueo(INDICE_SPRINTS, "sprints.index_not_json");
		return { estados: [], hallazgos };
	}
	if (!Value.Check(IndiceSchema, datos)) {
		const first = [...Value.Errors(IndiceSchema, datos)][0];
		bloqueo(INDICE_SPRINTS, "sprints.index_format", { where: first?.instancePath ?? "" });
		return { estados: [], hallazgos };
	}
	const indice = datos as Static<typeof IndiceSchema>;

	// each story is read once however many sprints (or repetitions) name it; null is a story that is not there
	const historias = new Map<string, { hechas: number; total: number } | null>();
	const leerHistoria = (historia: string): { hechas: number; total: number } | null => {
		const carpeta = `docs/historias/${historia}`;
		if (!existe(join(raiz, carpeta))) return null;
		let tareas = { hechas: 0, total: 0 };
		for (const nombre of DOCUMENTOS_HISTORIA) {
			const doc = leer(`${carpeta}/${nombre}`);
			if ("codigo" in doc) {
				bloqueo(`${carpeta}/${nombre}`, doc.codigo, doc.params);
				continue;
			}
			if (nombre === "checklist-tareas.md") tareas = contarTareas(doc.texto);
		}
		return tareas;
	};
	const estados: EstadoSprint[] = [];
	const vistos = new Set<string>();
	for (const sprint of indice.sprints) {
		const clave = sprint.id.toLowerCase();
		if (NOMBRES_RESERVADOS.has(clave) || vistos.has(clave)) {
			bloqueo(INDICE_SPRINTS, NOMBRES_RESERVADOS.has(clave) ? "sprints.id_reserved" : "sprints.id_repeated", { id: nombreSeguro(sprint.id) });
			continue;
		}
		vistos.add(clave);
		let hechas = 0;
		let total = 0;
		for (const historia of new Set(sprint.historias)) {
			let t = historias.get(historia);
			if (t === undefined) {
				t = leerHistoria(historia);
				historias.set(historia, t);
			}
			if (t === null) {
				bloqueo(INDICE_SPRINTS, "sprints.story_missing", { sprint: sprint.id, story: historia });
				continue;
			}
			hechas += t.hechas;
			total += t.total;
		}
		const cerrado = total > 0 && hechas === total;
		estados.push({ id: sprint.id, titulo: nombreSeguro(sprint.titulo), hechas, total, cerrado });
		if (!cerrado) continue;
		const faltan = ["lecciones.md", "memoria.md"].filter((n) => "codigo" in leer(`${CARPETA_SPRINTS}/${sprint.id}/${n}`));
		if (faltan.length > 0) bloqueo(`${CARPETA_SPRINTS}/${sprint.id}`, "sprints.incomplete", { sprint: sprint.id, missing: faltan.join(", ") });
	}
	return { estados, hallazgos };
}

export function comprobarSprints(raiz: string): SprintFinding[] {
	return analizarSprints(raiz).hallazgos;
}
