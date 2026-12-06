// Entry point: loads the packaged catalogs and the optional project override, and builds a translator.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveLocale, SUPPORTED_LOCALES, type Locale, type LocaleEnv } from "./locale.ts";
import { createTranslator, type Catalog, type Catalogs, type Translator } from "./translator.ts";

export * from "./locale.ts";
export * from "./translator.ts";
export * from "./parity.ts";
export * from "./variants.ts";

const CATALOG_DIR = join(import.meta.dirname, "catalogs");

function readCatalog(file: string): Catalog {
	const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`catalog ${file} must be an object`);
	for (const [key, value] of Object.entries(parsed)) {
		if (typeof value !== "string") throw new Error(`catalog ${file}: ${key} must be a string`);
	}
	return parsed as Catalog;
}

export function loadCatalogs(directory = CATALOG_DIR): Catalogs {
	return { es: readCatalog(join(directory, "es.json")), en: readCatalog(join(directory, "en.json")) };
}

/** Project overrides live in `<project>/.evol/i18n/<locale>.json`; a missing file means no override. */
export function loadProjectOverrides(projectRoot: string): Partial<Record<Locale, Catalog>> {
	const overrides: Partial<Record<Locale, Catalog>> = {};
	for (const locale of SUPPORTED_LOCALES) {
		const file = join(projectRoot, ".evol", "i18n", `${locale}.json`);
		if (existsSync(file)) overrides[locale] = readCatalog(file);
	}
	return overrides;
}

export interface TranslatorFromEnvOptions {
	env: LocaleEnv;
	/** Forced locale from configuration (`evol.config.json`), if any. */
	configured?: string;
	projectRoot?: string;
}

export function translatorFromEnv(options: TranslatorFromEnvOptions): Translator {
	return createTranslator({
		locale: resolveLocale(options.env, options.configured),
		catalogs: loadCatalogs(),
		overrides: options.projectRoot ? loadProjectOverrides(options.projectRoot) : {},
	});
}
