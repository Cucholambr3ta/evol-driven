// Read-only window on Engram (through the tower server's /api/memory proxy). Nothing is written or reviewed from here.
import { reviewMemory, searchMemory, type Memory } from "../api.ts";
import { h } from "../dom.ts";
import { t, type Key } from "../i18n.ts";
import { renderMarkdown } from "../markdown.ts";
import type { Project } from "../types.ts";
import { openDialog } from "./dialog.ts";

const SHELVES = ["decision", "bugfix", "preference", "architecture", "discovery", "pattern"];
const SHOWN = 6;

export function groupByShelf(found: readonly Memory[]): Array<[string, Memory[]]> {
	const by = new Map<string, Memory[]>();
	for (const m of found) {
		const k = SHELVES.includes(m.type ?? "") ? m.type! : "other";
		by.set(k, [...(by.get(k) ?? []), m]);
	}
	return [...by];
}

export function openLibrary(project: Project): void {
	const input = h("input", { class: "search", type: "search", "aria-label": t("lib.search"), placeholder: t("lib.search"), value: project.id });
	const shelves = h("div", { class: "shelfset" });
	const page = h("article", { class: "page muted" }, t("lib.pick"));
	openDialog("library", t("lib.title"), t("lib.sub", { project: project.id }), h("div", { class: "lib" }, h("div", { class: "shelves" }, input, shelves), page), true);
	let found: Memory[] = [];
	let review: Memory[] = [];
	const unfolded = new Set<string>();
	const show = (m: Memory) => {
		page.classList.remove("muted");
		const body = h("div"); body.innerHTML = renderMarkdown(m.content ?? ""); // escape-first renderer
		page.replaceChildren(h("h3", {}, m.title ?? t("lib.untitled")), h("div", { class: "tag" }, `${m.type ?? "memory"}${m.created_at ? ` · ${m.created_at}` : ""}`), body);
	};
	const shelf = (label: string, items: Memory[], folded = false): HTMLElement | undefined => {
		if (!items.length) return undefined;
		const all = unfolded.has(label);
		const visible = folded && !all ? [] : all ? items : items.slice(0, SHOWN);
		const books = visible.map((m) => {
			const b = h("button", { type: "button", class: "book", title: m.title ?? "" }, m.title ?? t("lib.untitled"));
			b.addEventListener("click", () => { shelves.querySelectorAll(".book[aria-pressed]").forEach((x) => x.removeAttribute("aria-pressed")); b.setAttribute("aria-pressed", "true"); show(m); });
			return b;
		});
		const more = items.length - visible.length;
		const fold = more > 0 ? h("button", { type: "button", class: "more" }, t("lib.more", { n: more })) : undefined;
		fold?.addEventListener("click", () => { unfolded.add(label); draw(); });
		return h("div", { class: "shelf" }, h("h4", {}, label, h("span", {}, String(items.length))), h("div", { class: "books" }, ...books), fold);
	};
	const draw = () => {
		const nodes = [...groupByShelf(found).map(([k, v]) => shelf(t(`shelf.${k}` as Key), v)), shelf(t("lib.review"), review, true)].filter((n): n is HTMLElement => !!n);
		shelves.replaceChildren(...(nodes.length ? nodes : [h("p", { class: "muted" }, t("lib.none"))]));
	};
	// Requests can overlap: only the newest search may draw its results.
	let generation = 0;
	const search = async () => {
		const mine = ++generation;
		try {
			const [f, r] = await Promise.all([searchMemory(project.id, input.value.trim()), reviewMemory(project.id)]);
			if (mine !== generation) return;
			found = f; review = r; draw();
		} catch {
			if (mine === generation) shelves.replaceChildren(h("p", { class: "muted" }, t("lib.unreachable")));
		}
	};
	let timer: ReturnType<typeof setTimeout> | undefined;
	input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => void search(), 300); });
	input.addEventListener("keydown", (e) => e.stopPropagation());
	void search();
}
