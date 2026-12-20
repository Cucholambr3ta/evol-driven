// Draws one floor of the Nexus building (SVG layers + doors + people) for a live session.
import type { RoomId } from "../model.ts";
import type { TowerSnapshot } from "../types.ts";
import { occupants } from "./occupants.ts";
import { CUTAWAY } from "./cutaway.ts";
import { project, roomAt, roomIndex, standingPoint } from "./space.ts";

const NS = "http://www.w3.org/2000/svg";
const BASE = "./nexus/cutaway/";
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] => {
	const node = document.createElementNS(NS, tag);
	for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
	parent?.append(node);
	return node;
};

export interface FloorView {
	root: SVGSVGElement;
	/** Replaces the people, keeping the architecture. */
	update(snapshot: TowerSnapshot): void;
	/** Marks the selected room (ring) or none. */
	select(room: RoomId | undefined): void;
}

export function createFloor(onRoom: (room: RoomId) => void, onError: () => void): FloorView {
	const root = svg("svg", { viewBox: `0 0 ${CUTAWAY.width} ${CUTAWAY.height}`, class: "floor-art", role: "presentation", "aria-hidden": "true" });
	const art = svg("g", {}, root);
	const layers: Array<{ depth: number; node: SVGElement }> = [];
	for (const l of CUTAWAY.layers) {
		const node = svg("image", { href: `${BASE}${l.name}.png`, width: CUTAWAY.width, height: CUTAWAY.height, class: "layer", "data-layer": l.name }, art);
		node.addEventListener("error", onError);
		layers.push({ depth: l.depth, node });
	}
	const ring = svg("ellipse", { rx: 16, ry: 7, class: "ring", hidden: "" }, art);
	for (const r of CUTAWAY.rooms) {
		const [x, y] = project(r.door);
		const depth = r.door[1] + 1;
		const door = svg("image", { x: x - 17, y: y - 35, width: 32, height: 36, href: "./nexus/puertas/frame_00001.png", class: "door" });
		const after = layers.find((l) => l.depth > depth);
		art.insertBefore(door, after?.node ?? null);
	}
	const people = svg("g", { class: "people" }, art);
	root.addEventListener("click", (event) => {
		const box = root.getBoundingClientRect();
		const scale = CUTAWAY.width / box.width;
		const room = roomAt([(event.clientX - box.left) * scale, (event.clientY - box.top) * scale]);
		if (room) onRoom(room);
	});
	return {
		root,
		update(snapshot) {
			people.replaceChildren();
			const taken = new Map<RoomId, number>();
			for (const o of occupants(snapshot)) {
				const k = taken.get(o.room) ?? 0;
				taken.set(o.room, k + 1);
				const [x, y] = standingPoint(o.room, k);
				const g = svg("g", { transform: `translate(${x} ${y})`, class: `person ${o.kind}`, "data-room": o.room }, people);
				svg("ellipse", { rx: 11, ry: 4, class: "shadow" }, g);
				const size = o.kind === "orchestrator" ? 1 : 0.78;
				svg("image", { href: "./identidad/front.png", x: -16 * size, y: -44 * size, width: 32 * size, height: 44 * size }, g);
				if (o.waiting) svg("circle", { cx: 17 * size, cy: -40 * size, r: 6, class: "wait" }, g);
			}
		},
		select(room) {
			if (!room) { ring.setAttribute("hidden", ""); return; }
			const [x, y] = project(CUTAWAY.rooms[roomIndex(room)]!.anchor);
			ring.setAttribute("cx", String(x));
			ring.setAttribute("cy", String(y));
			ring.removeAttribute("hidden");
		},
	};
}
