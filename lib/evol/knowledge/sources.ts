// Registering, reviewing and retiring reference sources. These are library functions: the commands that call them
// come with the CLI stage. `acceptDocument` and `retireSource` are acts of a person (a rejected document gets in only
// because someone read it); the agent-facing tools of this stage never reach them.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "../errors.ts";
import { t } from "../i18n.ts";
import { captureGit, copyLocal, filesOf, hashTree, SUBPATH } from "./capture.ts";
import { publish, reviewCapture, sha256Of } from "./gate.ts";
import type { Review, ReviewScanners } from "./gate.ts";
import type { KnowledgeSource } from "./model.ts";
import { capturePath, getSource, ID, readRegistry, readyPath, updateRegistry } from "./store.ts";

const SPDX = /^[A-Za-z0-9][A-Za-z0-9.+-]*(\s+(OR|AND|WITH)\s+[A-Za-z0-9][A-Za-z0-9.+-]*)*$/;
const HTTPS = /^https:\/\/[^\s/]+\S*$/;
const NPM_PACKAGE = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

export interface AddSourceInput {
	id: string;
	nombre: string;
	/** The version of the software the documentation describes. */
	version: string;
	/** An SPDX expression or «desconocida». */
	licencia: string;
	licenciaUrl?: string;
	git?: string;
	commit?: string;
	subcarpeta?: string;
	ruta?: string;
	origen?: string;
	usoPrivado?: string;
	por?: string;
	/** Allowed git protocols; tests add `file`. People only get `https`. */
	protocols?: readonly string[];
	now?: Date;
}

/** Validates everything first and reports every problem together, then captures. A capture is never rewritten. */
export function addSource(input: AddSourceInput): KnowledgeSource {
	const problems: string[] = [];
	const need = (value: string | undefined, label: string): string => {
		if ((value ?? "").trim() === "") problems.push(t("knowledge.add.missing", { what: label }));
		return (value ?? "").trim();
	};
	const id = input.id;
	if (!ID.test(id)) problems.push(t("knowledge.add.bad_id"));
	const nombre = need(input.nombre, "--nombre");
	const version = need(input.version, "--version");
	const spdx = need(input.licencia, "--licencia");
	const unknown = spdx.toLowerCase() === "desconocida";
	if (spdx !== "" && !unknown && !SPDX.test(spdx)) problems.push(t("knowledge.add.bad_spdx", { spdx }));
	const licenseUrl = (input.licenciaUrl ?? "").trim();
	if (!unknown && !HTTPS.test(licenseUrl)) problems.push(t("knowledge.add.license_url"));
	const privateUse = (input.usoPrivado ?? "").trim();
	const owner = (input.por ?? "").trim();
	if (unknown && (privateUse === "" || owner === "")) problems.push(t("knowledge.add.unknown_needs_owner"));
	if (!unknown && privateUse !== "") problems.push(t("knowledge.add.private_only_unknown"));

	const git = (input.git ?? "").trim();
	const ruta = (input.ruta ?? "").trim();
	const subfolder = (input.subcarpeta ?? "").trim();
	const commit = (input.commit ?? "").trim();
	if ((git === "") === (ruta === "")) problems.push(t("knowledge.add.one_origin"));
	let originUrl = git;
	if (git !== "" && !(input.protocols ?? ["https"]).includes("file") && !HTTPS.test(git)) problems.push(t("knowledge.add.git_https"));
	if (subfolder !== "" && git === "") problems.push(t("knowledge.add.subfolder_git_only"));
	if (subfolder !== "" && !SUBPATH.test(subfolder)) problems.push(t("knowledge.add.bad_subpath"));
	if (git !== "" && !/^[0-9a-f]{40}$/.test(commit)) problems.push(t("knowledge.add.bad_commit"));
	if (ruta !== "") {
		originUrl = (input.origen ?? "").trim();
		if (!HTTPS.test(originUrl)) problems.push(t("knowledge.add.origin_url"));
	}
	if (problems.length > 0) throw new UserError("knowledge.add.rejected", { problems: problems.map((p) => `  - ${p}`).join("\n") });

	return updateRegistry((registry) => {
		if (registry.fuentes[id]) throw new UserError("knowledge.add.exists", { id });
		const dest = capturePath(id);
		rmSync(dest, { recursive: true, force: true });
		try {
			if (git !== "") captureGit(git, commit, dest, input.protocols ?? ["https"], subfolder || undefined);
			else copyLocal(ruta, dest);
		} catch (error) {
			rmSync(dest, { recursive: true, force: true });
			throw error;
		}
		const { hash, archivos } = hashTree(dest);
		if (archivos === 0) {
			rmSync(dest, { recursive: true, force: true });
			throw new UserError("knowledge.add.empty_capture");
		}
		const now = (input.now ?? new Date()).toISOString();
		const source: KnowledgeSource = {
			id,
			nombre,
			version,
			origen: { tipo: git !== "" ? "git" : "local", url: originUrl, ...(git !== "" ? { commit } : {}), ...(git !== "" && subfolder !== "" ? { subcarpeta: subfolder } : {}) },
			capturadoEl: now,
			licencia: { spdx: unknown ? "desconocida" : spdx, ...(unknown ? {} : { comprobada: { url: licenseUrl, el: now } }) },
			hash,
			archivos,
			...(unknown ? { usoPrivado: { motivo: privateUse, responsable: owner, el: now } } : {}),
			citable: !unknown,
			estado: "capturada",
		};
		registry.fuentes[id] = source;
		return source;
	});
}

/** The act of a person: what an indexer may read goes away; the capture and the record stay as evidence. */
export function retireSource(id: string, motivo: string, now: Date = new Date()): KnowledgeSource {
	if (motivo.trim() === "") throw new UserError("knowledge.retire.reason_missing");
	return updateRegistry((registry) => {
		const source = getSource(registry, id);
		source.estado = "retirada";
		source.retirada = { el: now.toISOString(), motivo: motivo.trim() };
		delete source.revision;
		rmSync(readyPath(source.id), { recursive: true, force: true });
		return source;
	});
}

export interface ReviewOutcome extends Review {
	fuente: string;
	listoEn: string;
}

/** Runs the gate over the capture and publishes what passed. A capture that changed since it was registered is refused. */
export function reviewSource(id: string, scanners: ReviewScanners | undefined, now: Date = new Date()): ReviewOutcome {
	return updateRegistry((registry) => {
		const source = getSource(registry, id);
		if (source.estado === "retirada") throw new UserError("knowledge.source_retired", { id: source.id });
		const dir = capturePath(source.id);
		if (hashTree(dir).hash !== source.hash) throw new UserError("knowledge.capture_changed", { id: source.id });
		const result = reviewCapture(dir, source.aceptaciones ?? [], scanners);
		publish(dir, readyPath(source.id), result.aceptados);
		source.estado = "revisada";
		source.revision = {
			el: now.toISOString(),
			aceptados: result.aceptados.length,
			rechazados: result.rechazados.length,
			avisos: result.avisos.length,
			aceptadosPorPersona: result.aceptadosPorPersona.length,
			hashListo: hashTree(readyPath(source.id)).hash,
		};
		return { fuente: source.id, ...result, listoEn: readyPath(source.id) };
	});
}

/**
 * A person accepts, in writing, a document the gate rejected. Only what the gate actually rejects can be accepted
 * (it is not a way around the review) and the acceptance is tied to the file's hash. The caller must be a human act.
 */
export function acceptDocument(id: string, ruta: string, motivo: string, responsable: string, scanners: ReviewScanners | undefined, now: Date = new Date()): { motivos: string[] } {
	if (ruta === "" || motivo.trim() === "" || responsable.trim() === "") throw new UserError("knowledge.accept.missing");
	return updateRegistry((registry) => {
		const source = getSource(registry, id);
		if (source.estado === "retirada") throw new UserError("knowledge.source_retired", { id });
		if (!filesOf(capturePath(id)).includes(ruta)) throw new UserError("knowledge.accept.not_in_capture", { path: ruta, id });
		const rejection = reviewCapture(capturePath(id), [], scanners).rechazados.find((r) => r.ruta === ruta);
		if (!rejection) throw new UserError("knowledge.accept.not_rejected", { path: ruta });
		source.aceptaciones = [
			...(source.aceptaciones ?? []).filter((a) => a.ruta !== ruta),
			{ ruta, sha256: sha256Of(join(capturePath(id), ruta)), motivo: motivo.trim(), responsable: responsable.trim(), el: now.toISOString() },
		];
		return { motivos: rejection.motivos };
	});
}

export function setSourcePackage(id: string, pkg: string): void {
	if (!NPM_PACKAGE.test(pkg)) throw new UserError("knowledge.package.invalid", { pkg });
	updateRegistry((registry) => {
		getSource(registry, id).paquete = pkg;
	});
}

export function listSources(): KnowledgeSource[] {
	return Object.values(readRegistry().fuentes);
}
