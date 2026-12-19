// The evol core talks to people only through catalog keys (D5). The translator follows the system locale
// unless an entry point sets another one (configured locale, tests).
import { translatorFromEnv, type Params, type Translator } from "../i18n/index.ts";

let current: Translator | undefined;

export function setTranslator(translator: Translator | undefined): void {
	current = translator;
}

function translator(): Translator {
	current ??= translatorFromEnv({ env: process.env });
	return current;
}

export function t(key: string, params?: Params): string {
	return translator().t(key, params);
}

/** The language people currently read (for tools that need a region, like the Word generator). */
export function currentLocale(): "es" | "en" {
	return translator().locale;
}
