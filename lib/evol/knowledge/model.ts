// The record of reference documentation (D1: no external search engine). One versioned schema; a registry that does
// not validate is never overwritten (see store.ts).
import { Type, type Static } from "typebox";

export const REGISTRY_VERSION = 1;

const nonEmpty = () => Type.String({ minLength: 1 });

export const SourceStateSchema = Type.Union([Type.Literal("capturada"), Type.Literal("revisada"), Type.Literal("retirada")]);
export type SourceState = Static<typeof SourceStateSchema>;

export const KnowledgeSourceSchema = Type.Object({
	id: nonEmpty(),
	nombre: nonEmpty(),
	/** The version of the software the documentation describes. */
	version: nonEmpty(),
	origen: Type.Object({
		tipo: Type.Union([Type.Literal("git"), Type.Literal("local")]),
		url: nonEmpty(),
		commit: Type.Optional(Type.String()),
		subcarpeta: Type.Optional(Type.String()),
	}),
	capturadoEl: nonEmpty(),
	licencia: Type.Object({
		/** An SPDX expression, or «desconocida». */
		spdx: nonEmpty(),
		/** Where and when it was checked at the source; absent only for an unknown license. */
		comprobada: Type.Optional(Type.Object({ url: nonEmpty(), el: nonEmpty() })),
	}),
	/** The npm package this documentation describes: lets `status` compare it with the project's lockfile. */
	paquete: Type.Optional(Type.String()),
	/** Hash of the captured tree: the path and content of every file, in order. */
	hash: nonEmpty(),
	archivos: Type.Number(),
	/** An unknown license only gets in when a person accepts it in writing as «uso privado». */
	usoPrivado: Type.Optional(Type.Object({ motivo: nonEmpty(), responsable: nonEmpty(), el: nonEmpty() })),
	/** False for «uso privado»: the text is never quoted verbatim in a report. */
	citable: Type.Boolean(),
	/**
	 * Documents the gate rejected and a person accepted after reading them (a sample token in a JWT guide, a bidi
	 * example in an XSS guide). Tied to the file's own hash: if the content changes, the acceptance no longer applies.
	 */
	aceptaciones: Type.Optional(Type.Array(Type.Object({ ruta: nonEmpty(), sha256: nonEmpty(), motivo: nonEmpty(), responsable: nonEmpty(), el: nonEmpty() }))),
	estado: SourceStateSchema,
	revision: Type.Optional(
		Type.Object({
			el: nonEmpty(),
			aceptados: Type.Number(),
			rechazados: Type.Number(),
			avisos: Type.Number(),
			aceptadosPorPersona: Type.Number(),
			/** Hash of the tree the gate published in `ready`: what is indexed is exactly what passed the review. */
			hashListo: Type.Optional(Type.String()),
		}),
	),
	retirada: Type.Optional(Type.Object({ el: nonEmpty(), motivo: nonEmpty() })),
});
export type KnowledgeSource = Static<typeof KnowledgeSourceSchema>;

export const RegistrySchema = Type.Object({
	version: Type.Literal(REGISTRY_VERSION),
	fuentes: Type.Record(Type.String(), KnowledgeSourceSchema),
});
export type Registry = Static<typeof RegistrySchema>;
