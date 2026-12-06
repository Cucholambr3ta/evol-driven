import { UserError } from "./errors.ts";
import { t } from "./i18n.ts";

/** The fourteen disciplines every project starts with unless a profile says otherwise. */
export const BASE_DISCIPLINES = ["SDD", "FDD", "DDD", "THREAT", "BDD", "ATDD", "TDD", "STDD", "SecDD", "ADD", "GRANULAR", "INVESTIGACION", "REQDD", "SPRINTDD"] as const;

export interface Profile {
	/** Catalog key of the one-line summary (profile.<name>); never stored text. */
	resumen: string;
	disciplinas: string[];
}

/** Disciplines by kind of project. `base` is the default. Ids are the renamed ones (D15). */
export const PROFILES: Record<string, Profile> = {
	base: { resumen: "profile.base", disciplinas: [...BASE_DISCIPLINES] },
	api: { resumen: "profile.api", disciplinas: [...BASE_DISCIPLINES, "OAPIDD", "APIVDD", "CCDD", "OBSDD", "DeprecationDD", "PDD"] },
	web: { resumen: "profile.web", disciplinas: [...BASE_DISCIPLINES, "UXDD", "A11yDD", "UDD", "PDD"] },
	erp: { resumen: "profile.erp", disciplinas: [...BASE_DISCIPLINES, "MDD", "COMPLIANCE", "PrivacyDD", "OAPIDD", "DebtBudgetDD"] },
	lib: { resumen: "profile.lib", disciplinas: ["SDD", "DDD", "THREAT", "BDD", "TDD", "STDD", "SecDD", "APIVDD", "DeprecationDD"] },
	script: { resumen: "profile.script", disciplinas: ["SDD", "BDD", "TDD", "SecDD", "THREAT"] },
};

export function profileNames(): string[] {
	return Object.keys(PROFILES);
}

export function profileSummary(name: string): string {
	return t(getProfile(name).resumen);
}

export function getProfile(name: string): Profile {
	const profile = PROFILES[name];
	if (!profile) throw new UserError("profile.unknown", { name, names: profileNames().join(", ") });
	return profile;
}
