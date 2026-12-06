// One language variant per resource (skills, agents, prompts): exactly one path is chosen, never both
// (S3: resources_discover returns the chosen paths, so a resource is never loaded twice).
import { FALLBACK_LOCALE, type Locale } from "./locale.ts";

export type Variants = Partial<Record<Locale, string>>;

export function selectVariant(variants: Variants, locale: Locale): string | undefined {
	return variants[locale] ?? variants[FALLBACK_LOCALE];
}

/** Picks one path per resource name; a resource without any variant is omitted. */
export function selectVariants(resources: Readonly<Record<string, Variants>>, locale: Locale): Record<string, string> {
	const chosen: Record<string, string> = {};
	for (const [name, variants] of Object.entries(resources)) {
		const path = selectVariant(variants, locale);
		if (path !== undefined) chosen[name] = path;
	}
	return chosen;
}
