import { Type, type Static } from "typebox";
import { verifyGate } from "./controller.ts";
import { readLog } from "./gate.ts";
import { t } from "./i18n.ts";
import { packageVersion } from "./paths.ts";
import { controllerOf } from "./pipeline.ts";
import type { PipelineContext } from "./pipeline.ts";
import { statusReport } from "./status.ts";

export const EXPORT_SCHEMA = "evol-export/1";

const Reference = () => Type.Object({ archivo: Type.String(), nombre: Type.String() });
const CriterionSchema = Type.Object({ id: Type.String(), modulo: Type.String(), texto: Type.String(), escenarios: Type.Array(Reference()), pruebas: Type.Array(Reference()) });

export const ExportSchema = Type.Object({
	schema: Type.Literal(EXPORT_SCHEMA),
	evol: Type.Object({ version: Type.String() }),
	proyecto: Type.Object({ nombre: Type.String(), codeIntel: Type.Literal("native") }),
	pipeline: Type.Object({
		fase: Type.String(),
		completadas: Type.Array(Type.Object({ fase: Type.String(), en: Type.String(), adoptada: Type.Boolean() })),
		aprobacion: Type.Object({ estado: Type.String(), detalle: Type.Union([Type.String(), Type.Null()]) }),
		disciplinas: Type.Array(
			Type.Object({
				modulo: Type.String(),
				id: Type.String(),
				nombre: Type.String(),
				artefactos: Type.Array(Type.Object({ patron: Type.String(), encontrados: Type.Number(), min: Type.Number(), pendientes: Type.Number() })),
			}),
		),
	}),
	modulos: Type.Array(Type.Object({ nombre: Type.String(), raiz: Type.String(), disciplinas: Type.Array(Type.String()) })),
	aprobaciones: Type.Object({
		/** null when the log cannot be checked (the gate key is not on this machine). */
		integra: Type.Union([Type.Boolean(), Type.Null()]),
		entradas: Type.Array(Type.Object({ seq: Type.Number(), fase: Type.String(), aprobador: Type.String(), en: Type.String(), artefactos: Type.Number(), huella: Type.String() })),
	}),
	cobertura: Type.Object({ criterios: Type.Array(CriterionSchema), sinEscenario: Type.Array(Type.String()), sinPrueba: Type.Array(Type.String()), huerfanos: Type.Array(Type.String()) }),
	riesgo: Type.Object({
		disponible: Type.Boolean(),
		motivo: Type.Union([Type.String(), Type.Null()]),
		archivos: Type.Array(Type.Object({ archivo: Type.String(), alcance: Type.Number(), unidades: Type.Number(), cubiertas: Type.Number(), riesgo: Type.Number() })),
	}),
});

export type ExportData = Static<typeof ExportSchema>;

/** Code-intelligence reports arrive with E4b; until then the export says so instead of inventing numbers. */
export interface ExportProviders {
	coverage?: (ctx: PipelineContext) => ExportData["cobertura"];
	risk?: (ctx: PipelineContext) => ExportData["riesgo"]["archivos"];
}

/**
 * One versioned data set for reports and UIs. It carries counts, hashes and titles only: never the gate key, signatures,
 * nonces or the content of memories. Deterministic for a given project state.
 */
export function buildExport(ctx: PipelineContext, providers: ExportProviders = {}): ExportData {
	const status = statusReport(ctx);
	const log = readLog(ctx.root);
	const verified = verifyGate(controllerOf(ctx));
	let risk: ExportData["riesgo"] = { disponible: false, motivo: t("export.risk_unavailable"), archivos: [] };
	if (providers.risk) {
		try {
			risk = { disponible: true, motivo: null, archivos: providers.risk(ctx) };
		} catch (error) {
			risk = { disponible: false, motivo: (error as Error).message, archivos: [] };
		}
	}
	return {
		schema: EXPORT_SCHEMA,
		evol: { version: packageVersion() },
		proyecto: { nombre: ctx.config.name, codeIntel: ctx.config.codeIntel },
		pipeline: {
			fase: status.phase,
			completadas: ctx.state.completed.map((c) => ({ fase: c.phase, en: c.at, adoptada: c.adopted === true })),
			aprobacion: { estado: status.approval.state, detalle: status.approval.detail ?? null },
			disciplinas: status.disciplines.map(({ module, ...rest }) => ({ modulo: module, ...rest })),
		},
		modulos: ctx.config.modules.map((m) => ({ nombre: m.name, raiz: m.root, disciplinas: m.disciplinas })),
		aprobaciones: {
			integra: verified.ok ? true : verified.reason === "gate.key_missing" ? null : false,
			entradas: log.map((e) => ({ seq: e.seq, fase: e.phase, aprobador: e.approver, en: e.timestamp, artefactos: Object.keys(e.artifacts).length, huella: e.payload_hash })),
		},
		cobertura: providers.coverage ? providers.coverage(ctx) : { criterios: [], sinEscenario: [], sinPrueba: [], huerfanos: [] },
		riesgo: risk,
	};
}
