// Locale resolution for evol-driven (D5): configured override, then LC_ALL, LC_MESSAGES, LANG.
// Only `es` and `en` are supported; anything else (or nothing) falls back to Spanish.

export type Locale = "es" | "en";
export const SUPPORTED_LOCALES: readonly Locale[] = ["es", "en"];
export const FALLBACK_LOCALE: Locale = "es";

/** Parses a POSIX or BCP 47 tag (`es_CL.UTF-8`, `en-US`, `EN`) to a supported locale, or undefined. */
export function parseLocale(tag: string | undefined): Locale | undefined {
	if (typeof tag !== "string") return undefined;
	const language = tag.trim().toLowerCase().split(/[._@:-]/)[0];
	return language === "es" || language === "en" ? language : undefined;
}

export type LocaleEnv = Readonly<Record<string, string | undefined>>;

/**
 * `configured` wins when it names a supported locale. Otherwise the first non-empty of
 * LC_ALL, LC_MESSAGES and LANG decides (POSIX rule): if it is not es/en (for example `C`),
 * the result is the Spanish fallback rather than a lower-priority variable.
 */
export function resolveLocale(env: LocaleEnv, configured?: string): Locale {
	const forced = parseLocale(configured);
	if (forced) return forced;
	for (const name of ["LC_ALL", "LC_MESSAGES", "LANG"]) {
		const value = env[name];
		if (typeof value === "string" && value.trim() !== "") return parseLocale(value) ?? FALLBACK_LOCALE;
	}
	return FALLBACK_LOCALE;
}
