// The gate between the skills machinery and what Pi may read (E9/T2, D14, D27, plan §11.2/§11.4). Pi-free.
// The registry the shell advertises to the model scans folders on disk. Anything that lives inside the evol skills
// library or the controller's quarantine is evol's to vouch for: it is advertised only while its approval stands and
// only as the audited read-only copy of the chosen locale. Skills from anywhere else (Pi's own, the person's) are
// not this gate's business and pass through. Links that lost their approval are removed (automatic revocation).
import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { Locale } from "../../i18n/index.ts";
import { quarantineRoot } from "./dirs.ts";
import type { SkillsPaths } from "./dirs.ts";
import { installedSkills, uninstallSkill } from "./install.ts";
import type { Scope } from "./install.ts";
import { resolveApprovedSkills } from "./registry.ts";

export interface SkillGate {
	/** Real paths of the audited copies that may load, one per approved skill for the locale. */
	standing: string[];
	/** Real paths evol vouches for: where a skill that is not standing must be refused. */
	owned: string[];
}

export type GateVerdict = "aprobada" | "bloqueada" | "ajena";

// The real path; for a path that does not exist yet, the real path of its nearest existing folder
// plus the rest, so a link in the way (macOS /var -> /private/var) cannot make a path look foreign.
const real = (path: string): string => {
	const absolute = resolve(path);
	try {
		return realpathSync(absolute);
	} catch {
		const parent = dirname(absolute);
		return parent === absolute ? absolute : join(real(parent), basename(absolute));
	}
};
const inside = (path: string, root: string): boolean => path === root || path.startsWith(root + sep);

export function skillGate(paths: SkillsPaths, locale: Locale): SkillGate {
	return {
		standing: resolveApprovedSkills(paths, locale).loadable.map((s) => real(s.path)),
		owned: [quarantineRoot(paths), paths.library].map(real),
	};
}

/** Where a skill file stands: approved (inside a standing copy), blocked (evol's, not standing) or foreign. */
export function gateVerdict(gate: SkillGate, filePath: string): GateVerdict {
	const path = real(filePath);
	if (gate.standing.some((s) => inside(path, s))) return "aprobada";
	return gate.owned.some((o) => inside(path, o)) ? "bloqueada" : "ajena";
}

export const mayAdvertise = (gate: SkillGate, filePath: string): boolean => gateVerdict(gate, filePath) !== "bloqueada";

export interface Revoked {
	skill: string;
	carpeta: string;
}

/** Removes every installed link whose approval no longer stands (revoked, changed, or never audited). */
export function revokeObsoleteLinks(opts: { paths: SkillsPaths; locale: Locale; projectRoot: string | null; env?: NodeJS.ProcessEnv; home?: string }): Revoked[] {
	const removed: Revoked[] = [];
	for (const scope of ["proyecto", "global"] as Scope[]) {
		for (const row of installedSkills(opts.paths, scope, opts.projectRoot, opts.locale, opts.env, opts.home)) {
			if (row.estado !== "obsoleta") continue;
			const outcome = uninstallSkill({ paths: opts.paths, name: row.skill, scope, projectRoot: opts.projectRoot, ...(opts.env ? { env: opts.env } : {}), ...(opts.home ? { home: opts.home } : {}) });
			if (outcome.resultado === "quitada") removed.push({ skill: row.skill, carpeta: outcome.carpeta });
		}
	}
	return removed;
}
