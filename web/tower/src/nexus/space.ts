// Pure geometry of the Nexus floor (no DOM): isometric projection and who stands where.
import type { RoomId } from "../model.ts";
import { CUTAWAY } from "./cutaway.ts";

const [OX, OY] = CUTAWAY.origin;
/** World (x, y, height) to the picture's pixels. */
export const project = ([x, y, z = 0]: readonly [number, number, number?]): [number, number] => [OX + x - y, OY + y - z];
/** Picture pixels back to the floor plane. */
export const unproject = ([x, y]: readonly [number, number]): [number, number] => [x - OX + y - OY, y - OY];

export const ROOM_ORDER: readonly RoomId[] = CUTAWAY.rooms.map((r) => r.id as RoomId);
export const roomIndex = (id: RoomId): number => ROOM_ORDER.indexOf(id);

/** The room whose floor contains a picture point, if any. */
export function roomAt(point: readonly [number, number]): RoomId | undefined {
	const [x, y] = unproject(point);
	return CUTAWAY.rooms.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.d)?.id as RoomId | undefined;
}

/** Where the k-th occupant of a room stands: the anchor, then to the sides so nobody overlaps. */
export function standingPoint(room: RoomId, k: number): [number, number] {
	const r = CUTAWAY.rooms[roomIndex(room)]!;
	const side = k === 0 ? 0 : (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2) * 30;
	const x = Math.max(r.x + 12, Math.min(r.x + r.w - 12, r.anchor[0] + side));
	return project([x, r.anchor[1]]);
}
