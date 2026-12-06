// Key and placeholder parity between catalogs (R11). Used by tests and by `evol-driven doctor` later.
import { placeholders, type Catalog } from "./translator.ts";

export interface ParityIssue {
	kind: "missing-in-en" | "missing-in-es" | "params-differ";
	key: string;
	detail?: string;
}

export function checkParity(es: Catalog, en: Catalog): ParityIssue[] {
	const issues: ParityIssue[] = [];
	for (const key of Object.keys(es)) if (!(key in en)) issues.push({ kind: "missing-in-en", key });
	for (const key of Object.keys(en)) if (!(key in es)) issues.push({ kind: "missing-in-es", key });
	for (const key of Object.keys(es)) {
		const other = en[key];
		if (other === undefined) continue;
		const a = placeholders(es[key] as string).join(",");
		const b = placeholders(other).join(",");
		if (a !== b) issues.push({ kind: "params-differ", key, detail: `es{${a}} en{${b}}` });
	}
	return issues;
}
