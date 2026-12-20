import { floorState, helperRoom, orchestratorRoom, type RoomId } from "../model.ts";
import type { TowerSnapshot } from "../types.ts";

export interface Occupant { kind: "orchestrator" | "helper"; id: string; label: string; room: RoomId; waiting: boolean }

/** Who is in which room. Pure: the same snapshot always gives the same people. */
export function occupants(s: TowerSnapshot): Occupant[] {
	const out: Occupant[] = [{ kind: "orchestrator", id: s.sessionId, label: s.name, room: orchestratorRoom(s), waiting: floorState(s) === "need" }];
	for (const a of s.subagents) out.push({ kind: "helper", id: a.id, label: a.name, room: helperRoom(a), waiting: a.status === "waiting" });
	return out;
}
