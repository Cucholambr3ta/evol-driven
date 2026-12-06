import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { t } from "./i18n.ts";
import { PROFILES } from "./profiles.ts";
import { matchFiles } from "./verify.ts";

export interface Suggestion {
	id: string;
	motivo: string;
}

interface Rule {
	ids: string[];
	/** Catalog key of the reason (suggest.reason.*). */
	reason: string;
	deps?: RegExp;
	files?: string[];
}

const RULES: Rule[] = [
	{ ids: ["OAPIDD", "APIVDD"], reason: "suggest.reason.api", deps: /^(express|fastify|koa|hono|@nestjs\/core|@hapi\/hapi)$/, files: ["**/openapi.{json,yaml,yml}", "**/swagger.{json,yaml,yml}"] },
	{ ids: ["UXDD", "A11yDD"], reason: "suggest.reason.web", deps: /^(react|react-dom|vue|svelte|next|nuxt|@angular\/core)$/ },
	{ ids: ["MDD"], reason: "suggest.reason.database", deps: /^(pg|mysql2|better-sqlite3|prisma|@prisma\/client|typeorm|knex|drizzle-orm|sequelize)$/, files: ["**/migrations/**/*.sql"] },
	{ ids: ["EDA"], reason: "suggest.reason.events", deps: /^(kafkajs|amqplib|nats|bullmq)$/ },
	{ ids: ["OBSDD"], reason: "suggest.reason.telemetry", deps: /^(@opentelemetry\/.+|pino|winston)$/ },
	{ ids: ["PIPELINE"], reason: "suggest.reason.ci", files: [".github/workflows/*.{yml,yaml}", ".gitlab-ci.yml", "Dockerfile"] },
	{ ids: ["IODD"], reason: "suggest.reason.iac", files: ["**/*.tf"] },
];

function dependencies(root: string): string[] {
	const file = join(root, "package.json");
	if (!existsSync(file)) return [];
	try {
		const pkg = JSON.parse(readFileSync(file, "utf8")) as { dependencies?: object; devDependencies?: object };
		return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
	} catch {
		return [];
	}
}

/** Disciplines the project's own files and dependencies point to, minus the ones already enabled. */
export function suggestDisciplines(root: string, enabled: ReadonlySet<string>): Suggestion[] {
	const deps = dependencies(root);
	const suggestions = new Map<string, string>();
	for (const rule of RULES) {
		const byDep = rule.deps ? deps.find((d) => rule.deps?.test(d)) : undefined;
		const byFile = rule.files?.flatMap((p) => matchFiles(p, root))[0];
		const evidence = byDep ? t("suggest.evidence.dependency", { name: byDep }) : byFile ? t("suggest.evidence.file", { name: byFile }) : null;
		if (!evidence) continue;
		for (const id of rule.ids) if (!enabled.has(id) && !suggestions.has(id)) suggestions.set(id, `${t(rule.reason)} — ${evidence}`);
	}
	return [...suggestions].map(([id, motivo]) => ({ id, motivo }));
}

/** The profile whose disciplines overlap the most with the enabled ones (ties: first declared). */
export function closestProfile(enabled: ReadonlySet<string>): string {
	let best = "base";
	let bestScore = -1;
	for (const [name, profile] of Object.entries(PROFILES)) {
		const score = profile.disciplinas.filter((d) => enabled.has(d)).length;
		const missing = profile.disciplinas.length - score;
		const extra = [...enabled].filter((d) => !profile.disciplinas.includes(d)).length;
		const closeness = score - missing - extra;
		if (closeness > bestScore) {
			best = name;
			bestScore = closeness;
		}
	}
	return best;
}
