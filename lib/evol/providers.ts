// The checks the pipeline asks for by name (E4c): documentation, sections of a document and the security scan.
// Without one of them a phase that needs it blocks (verify.ts); with them it is checked for real.
import { comprobarParte, PARTES } from "./docs/check.ts";
import type { Parte } from "./docs/check.ts";
import { encabezados, normalizar } from "./docs/markdown.ts";
import { crearLector, nombreSeguro } from "./docs/read.ts";
import { t } from "./i18n.ts";
import { blockers, scan } from "./security/scan.ts";
import type { DocumentFinding, SectionFinding, VerifyProviders } from "./verify.ts";

const isPart = (part: string): part is Parte => (PARTES as readonly string[]).includes(part);

/** The `documentos` check: one part of the documentation of a module (`granular`, `requisitos`, `evidencia`, `sprints`). */
export function documentsProvider(part: string, moduleRoot: string): DocumentFinding[] {
	if (!isPart(part)) return [{ archivo: "-", mensaje: t("docs.unknown_part", { part: nombreSeguro(part) }), nivel: "bloqueo" }];
	return comprobarParte(part, moduleRoot);
}

/** The `secciones` check: every document has a heading for each section asked (accents, case and numbering do not matter). */
export function sectionsProvider(moduleRoot: string, files: string[], sections: { nombre: string; motivo?: string }[]): SectionFinding[] {
	const leer = crearLector(moduleRoot);
	const missing: SectionFinding[] = [];
	for (const rel of files) {
		const archivo = nombreSeguro(rel);
		const lectura = leer(rel);
		if (lectura.ok === false) {
			missing.push({ archivo, seccion: "", problema: lectura.motivo });
			continue;
		}
		const titulos = new Set(encabezados(lectura.texto).map((h) => normalizar(h.titulo)));
		for (const seccion of sections) {
			if (!titulos.has(normalizar(seccion.nombre))) missing.push({ archivo, seccion: seccion.nombre, ...(seccion.motivo ? { motivo: seccion.motivo } : {}) });
		}
	}
	return missing;
}

/**
 * The `escaneoSeguridad` check. Read-only on purpose: a verification must not touch the files an approval is pinned to,
 * or checking a phase would invalidate its own approval. Only the areas that read files run; the ones that send traffic
 * never run here. A required tool that is missing is a reason, with where to get it (D8).
 */
export function securityScanProvider(moduleRoot: string): string[] {
	return blockers(scan(moduleRoot));
}

export function defaultProviders(): VerifyProviders {
	return { documents: documentsProvider, sections: sectionsProvider, securityScan: securityScanProvider };
}
