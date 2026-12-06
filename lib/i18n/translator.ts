// `t(key, params)` over per-locale catalogs. Catalog keys are stable identifiers: persisted data
// (journal, state, gate-log) stores keys or codes, never translated text.
import { FALLBACK_LOCALE, type Locale } from "./locale.ts";

export type Params = Readonly<Record<string, string | number>>;
export type Catalog = Readonly<Record<string, string>>;
export type Catalogs = Readonly<Record<Locale, Catalog>>;

const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const PLURAL_SUFFIXES = ["zero", "one", "two", "few", "many", "other"] as const;

/** Names of the `{param}` placeholders in a message. */
export function placeholders(message: string): string[] {
	return [...new Set([...message.matchAll(PLACEHOLDER)].map((m) => m[1] as string))].sort();
}

/** Plural variants are written as `key.one`, `key.other`, ... and selected with the `count` param. */
export function baseKey(key: string): string {
	const dot = key.lastIndexOf(".");
	return dot > 0 && (PLURAL_SUFFIXES as readonly string[]).includes(key.slice(dot + 1)) ? key.slice(0, dot) : key;
}

export interface Translator {
	readonly locale: Locale;
	t(key: string, params?: Params): string;
	has(key: string): boolean;
}

export interface TranslatorOptions {
	locale: Locale;
	catalogs: Catalogs;
	/** Project overrides per locale (`.evol/i18n/<locale>.json`); they win over the packaged catalog. */
	overrides?: Partial<Record<Locale, Catalog>>;
}

export function createTranslator(options: TranslatorOptions): Translator {
	const { locale, catalogs, overrides = {} } = options;
	const order: Locale[] = locale === FALLBACK_LOCALE ? [locale] : [locale, FALLBACK_LOCALE];
	const lookup = (key: string): string | undefined => {
		for (const candidate of order) {
			const found = overrides[candidate]?.[key] ?? catalogs[candidate][key];
			if (found !== undefined) return found;
		}
		return undefined;
	};
	const pluralRules = new Intl.PluralRules(locale);
	return {
		locale,
		has: (key) => lookup(key) !== undefined || lookup(`${key}.other`) !== undefined,
		t(key, params = {}) {
			let message = lookup(key);
			if (message === undefined && typeof params.count === "number") {
				message = lookup(`${key}.${pluralRules.select(params.count)}`) ?? lookup(`${key}.other`);
			}
			if (message === undefined) return key; // visible, greppable, and never throws in a UI path
			return message.replace(PLACEHOLDER, (whole, name: string) => (name in params ? String(params[name]) : whole));
		},
	};
}
