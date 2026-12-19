// Where the knowledge lives. It belongs to the person, not to a project: the documentation of a library serves all
// their projects. It sits in the user's data folder, outside any workspace.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import Value from "typebox/value";
import { UserError } from "../errors.ts";
import { withLock } from "../codeintel/lock.ts";
import { REGISTRY_VERSION, RegistrySchema } from "./model.ts";
import type { KnowledgeSource, Registry } from "./model.ts";

export function knowledgeDir(env: NodeJS.ProcessEnv = process.env): string {
	if (env["EVOL_DRIVEN_KNOWLEDGE_DIR"]) return resolve(env["EVOL_DRIVEN_KNOWLEDGE_DIR"]);
	const xdg = env["XDG_DATA_HOME"];
	return join(xdg ? resolve(xdg) : join(homedir(), ".local", "share"), "evol-driven", "knowledge");
}

const registryFile = (): string => join(knowledgeDir(), "sources.json");
/** What was captured, exactly as it came. */
export const capturePath = (id: string): string => join(knowledgeDir(), "captures", id);
/** Only the documents that passed the review: the folder an indexer is allowed to read. */
export const readyPath = (id: string): string => join(knowledgeDir(), "ready", id);
/** The lexical index over `ready` (a cache: it can always be rebuilt from there). */
export const indexFile = (): string => join(knowledgeDir(), "index.sqlite");

export const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function readRegistry(): Registry {
	const file = registryFile();
	if (!existsSync(file)) return { version: REGISTRY_VERSION, fuentes: {} };
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(file, "utf8"));
	} catch {
		throw new UserError("knowledge.registry_unreadable", { file });
	}
	if (!Value.Check(RegistrySchema, parsed)) throw new UserError("knowledge.registry_unreadable", { file });
	return parsed;
}

export function writeRegistry(registry: Registry): void {
	mkdirSync(knowledgeDir(), { recursive: true });
	const temporary = `${registryFile()}.${process.pid}.tmp`;
	writeFileSync(temporary, `${JSON.stringify(registry, null, 2)}\n`);
	renameSync(temporary, registryFile());
}

/** Read-modify-write under a lock: two processes registering sources never lose each other's change. */
export function updateRegistry<T>(fn: (registry: Registry) => T): T {
	mkdirSync(knowledgeDir(), { recursive: true });
	return withLock(join(knowledgeDir(), "sources.lock"), () => {
		const registry = readRegistry();
		const result = fn(registry);
		writeRegistry(registry);
		return result;
	});
}

export function getSource(registry: Registry, id: string): KnowledgeSource {
	const source = registry.fuentes[id];
	if (!source) throw new UserError("knowledge.no_source", { id });
	return source;
}
