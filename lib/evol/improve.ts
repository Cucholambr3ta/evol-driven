// The improvement inbox. While working in a project, a person or an agent notices something the product should do
// better. It is written down here, with where it came from, and nothing is changed: improvements are made later, from
// this list. It is append-only (closing an item appends a line), so nothing that was noted can be rewritten.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Type, type Static } from "typebox";
import Value from "typebox/value";
import { UserError } from "./errors.ts";
import { userConfigDir } from "./skills/dirs.ts";

export const inboxFile = (env: NodeJS.ProcessEnv = process.env): string => join(userConfigDir(env), "mejoras", "buzon.jsonl");

const EntrySchema = Type.Object({
	id: Type.String(),
	fecha: Type.String(),
	proyecto: Type.Union([Type.String(), Type.Null()]),
	version: Type.String(),
	texto: Type.String({ minLength: 1 }),
	evidencia: Type.Optional(Type.String()),
	estado: Type.Union([Type.Literal("pendiente"), Type.Literal("hecha"), Type.Literal("descartada")]),
	nota: Type.Optional(Type.String()),
});
export type Improvement = Static<typeof EntrySchema>;

export function readInbox(file: string = inboxFile()): Improvement[] {
	if (!existsSync(file)) return [];
	const byId = new Map<string, Improvement>();
	for (const line of readFileSync(file, "utf8").split("\n")) {
		if (line.trim() === "") continue;
		let raw: unknown;
		try {
			raw = JSON.parse(line);
		} catch {
			continue;
		}
		// a later line for the same id replaces the earlier one: closing an item appends, never rewrites
		if (Value.Check(EntrySchema, raw)) byId.set((raw as Improvement).id, raw as Improvement);
	}
	return [...byId.values()];
}

export interface NewImprovement {
	texto: string;
	proyecto: string | null;
	version: string;
	evidencia?: string;
}

const MAX_TEXT = 2_000;

function append(file: string, entry: Improvement): void {
	mkdirSync(dirname(file), { recursive: true });
	appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

export function addImprovement(input: NewImprovement, file: string = inboxFile(), now: Date = new Date()): Improvement {
	const texto = input.texto.trim();
	if (texto === "") throw new UserError("improve.empty");
	if (texto.length > MAX_TEXT) throw new UserError("improve.too_long", { max: MAX_TEXT });
	const next = readInbox(file).reduce((max, e) => Math.max(max, Number(e.id.replace(/^m-/, "")) || 0), 0) + 1;
	const entry: Improvement = {
		id: `m-${String(next).padStart(3, "0")}`,
		fecha: now.toISOString(),
		proyecto: input.proyecto,
		version: input.version,
		texto,
		...(input.evidencia ? { evidencia: input.evidencia.slice(0, MAX_TEXT) } : {}),
		estado: "pendiente",
	};
	append(file, entry);
	return entry;
}

export function closeImprovement(id: string, estado: "hecha" | "descartada", nota: string | undefined, file: string = inboxFile()): Improvement {
	const found = readInbox(file).find((e) => e.id === id);
	if (!found) throw new UserError("improve.not_found", { id });
	const closed: Improvement = { ...found, estado, ...(nota ? { nota } : {}) };
	append(file, closed);
	return closed;
}
