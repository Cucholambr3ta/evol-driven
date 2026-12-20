// The tower's own es/en layer (D5), free of the DOM so tests can load it. It runs in the browser, so it cannot use the node catalogs of lib/i18n;
// tests/tower-web.test.ts keeps both dictionaries in step. Default: the browser's language if es or en, else Spanish.
import en from "./lang/en.ts";
import es from "./lang/es.ts";

export type Locale = "es" | "en";
export type Key = keyof typeof es;
const dictionaries: Record<Locale, Record<Key, string>> = { es, en };

export function detectLocale(languages: readonly string[], stored?: string | null): Locale {
	if (stored === "es" || stored === "en") return stored;
	for (const raw of languages) {
		const code = raw.toLowerCase().split("-")[0];
		if (code === "es" || code === "en") return code;
	}
	return "es";
}

let current: Locale = "es";
export const getLocale = (): Locale => current;
export function setLocale(locale: Locale): void {
	current = locale;
}

export function t(key: Key, params: Record<string, string | number> = {}): string {
	return dictionaries[current][key].replace(/\{(\w+)\}/g, (_m, name: string) => String(params[name] ?? `{${name}}`));
}
