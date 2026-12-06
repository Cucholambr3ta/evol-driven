import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { t } from "../i18n.ts";
import { indexStates } from "./lexical-index.ts";
import type { KnowledgeSource } from "./model.ts";
import { readRegistry } from "./store.ts";

/** A capture older than this is probably out of date. */
export const STALE_DAYS = 90;

export interface SourceStatus {
	id: string;
	nombre: string;
	version: string;
	estado: KnowledgeSource["estado"];
	capturadoEl: string;
	edadDias: number;
	fragmentos: number | null;
	indexada: boolean;
	avisos: string[];
}

const SEMVER = /^v?(\d+)\.(\d+)(?:\.\d+)?/;

/** The version of an npm package the project has installed, read from its lockfile; null when unknown. */
export function lockedVersion(root: string, pkg: string): string | null {
	const file = join(root, "package-lock.json");
	if (!existsSync(file)) return null;
	try {
		const lock = JSON.parse(readFileSync(file, "utf8")) as { packages?: Record<string, { version?: string }> };
		return lock.packages?.[`node_modules/${pkg}`]?.version ?? null;
	} catch {
		return null;
	}
}

/** Both are x.y: the documentation and the project agree on major and minor. */
export function sameMinor(docs: string, locked: string): boolean | null {
	const a = SEMVER.exec(docs);
	const b = SEMVER.exec(locked);
	if (!a || !b) return null;
	return a[1] === b[1] && a[2] === b[2];
}

export function knowledgeStatus(options: { root?: string | null; now?: Date } = {}): SourceStatus[] {
	const now = options.now ?? new Date();
	const states = indexStates();
	const rows: SourceStatus[] = [];
	for (const s of Object.values(readRegistry().fuentes)) {
		if (s.estado === "retirada") continue;
		const age = Math.floor((now.getTime() - new Date(s.capturadoEl).getTime()) / 86_400_000);
		const index = states.get(s.id);
		const warnings: string[] = [];
		if (s.estado !== "revisada") warnings.push(t("knowledge.status.not_reviewed", { state: s.estado }));
		else if (!index || index.estado === "missing") warnings.push(t("knowledge.status.not_indexed", { id: s.id }));
		else if (index.estado === "stale") warnings.push(t("knowledge.status.stale_index", { id: s.id }));
		if (age > STALE_DAYS) warnings.push(t("knowledge.status.old_capture", { days: age, max: STALE_DAYS }));
		if (options.root && s.paquete) {
			const locked = lockedVersion(options.root, s.paquete);
			if (locked && sameMinor(s.version, locked) === false) warnings.push(t("knowledge.status.version_drift", { docs: s.version, pkg: s.paquete, locked }));
		}
		rows.push({
			id: s.id,
			nombre: s.nombre,
			version: s.version,
			estado: s.estado,
			capturadoEl: s.capturadoEl,
			edadDias: age,
			fragmentos: index && index.estado !== "missing" ? index.fragmentos : null,
			indexada: index?.estado === "current",
			avisos: warnings,
		});
	}
	return rows;
}
