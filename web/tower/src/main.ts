// evol-driven Tower (ET3): live floors drawn as the Nexus cutaway, seven clickable rooms, selection by sessionId.
import "./style.css";
import { detectLocale, getLocale, setLocale, t, type Locale } from "./i18n.ts";
import { applyI18n } from "./i18n-dom.ts";
import { floorState, groupProjects, money, todoProgress, type RoomId } from "./model.ts";
import { createFloor } from "./nexus/floor.ts";
import { occupants } from "./nexus/occupants.ts";
import { ROOM_ORDER } from "./nexus/space.ts";
import { postAction } from "./api.ts";
import { h } from "./dom.ts";
import { dialogOpen } from "./panels/dialog.ts";
import { openArtifacts } from "./panels/artifacts.ts";
import { openConsumption } from "./panels/consumption.ts";
import { openIntercom, refreshIntercom } from "./panels/intercom.ts";
import { openLibrary } from "./panels/library.ts";
import { openNewFloor } from "./panels/newfloor.ts";
import { openTour, tourDismissed } from "./panels/tour.ts";

/** Strictness order. Lowering applies at once; raising is confirmed in that session's terminal. */
const MODES = ["normal", "auto", "yolo", "super-yolo"];
let armedStop: string | undefined;
let stopFailed: string | undefined;
let toured = false;
import type { Project, TowerSnapshot } from "./types.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const OFFLINE_AFTER_MS = 4000;
let projects: Project[] = [];
let current = "";
let sessions: TowerSnapshot[] = [];
// Panels follow a session, not a floor number: floors reorder and sessions come and go.
let selectedId = "";
let openRoom: RoomId | undefined;
let focusRoom: RoomId = ROOM_ORDER[0]!;
const floor = createFloor((room) => selectRoom(room, true), () => { $("asset-error").hidden = false; });

function store(key: string, value?: string): string | null {
	try {
		if (value !== undefined) localStorage.setItem(key, value);
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function currentProject(): Project | undefined {
	return projects.find((p) => p.cwd === current) ?? projects.find((p) => p.sessions.some((s) => floorState(s) === "need")) ?? projects[0];
}

function render(): void {
	projects = groupProjects(sessions);
	const project = currentProject();
	current = project?.cwd ?? "";
	$("empty").hidden = projects.length > 0;
	$("stage").hidden = projects.length === 0;

	const nav = $("projects");
	nav.replaceChildren(...projects.map((p) => {
		const b = document.createElement("button");
		b.type = "button";
		b.textContent = p.id;
		b.setAttribute("aria-pressed", String(p.cwd === current));
		b.addEventListener("click", () => { current = p.cwd; render(); });
		return b;
	}));

	const list = project?.sessions ?? [];
	if (!list.some((x) => x.sessionId === selectedId)) selectedId = (list.find((x) => floorState(x) === "need") ?? list[0])?.sessionId ?? "";
	const session = list.find((x) => x.sessionId === selectedId);

	$("floorbar").replaceChildren(...list.map((x, i) => {
		const b = document.createElement("button");
		b.type = "button";
		b.dataset["state"] = floorState(x);
		b.setAttribute("aria-pressed", String(x.sessionId === selectedId));
		b.textContent = `${t("floor", { n: i + 1 })} · ${x.name} · ${t(`state.${floorState(x)}`)}`;
		b.addEventListener("click", () => { selectedId = x.sessionId; render(); });
		return b;
	}));

	if (session && !$("art-frame").contains(floor.root)) $("art-frame").append(floor.root);
	if (session) floor.update(session);
	floor.select(openRoom ?? focusRoom);
	renderRooms(session);
	renderPanel(session, list.indexOf(session as TowerSnapshot));
	renderActions(project, session, list.indexOf(session as TowerSnapshot));
	refreshIntercom(session, list.indexOf(session as TowerSnapshot));
}

function renderActions(project: Project | undefined, session: TowerSnapshot | undefined, floorNo: number): void {
	const bar = $("actions");
	if (!project || !session) { bar.replaceChildren(); return; }
	const btn = (label: string, fn: () => void, extra: Record<string, string | boolean | undefined> = {}) => { const b = h("button", { type: "button", ...extra }, label); b.addEventListener("click", fn); return b; };
	const items: Array<Node> = [];
	if (session.basic) { bar.replaceChildren(h("p", { class: "muted" }, t("basic.note"))); return; }
	items.push(btn(`${t("action.talk")} (T)`, () => openIntercom(session, floorNo), { class: "primary" }));
	items.push(btn(`${t("action.artifacts")}${session.artifacts?.length ? ` (${session.artifacts.length})` : ""}`, () => openArtifacts(session)));
	items.push(btn(t("action.library"), () => openLibrary(project)));
	items.push(btn(`${t("action.newfloor")} (N)`, () => openNewFloor(project)));
	items.push(btn(t("action.usage"), () => openConsumption(projects)));
	const review = project.sessions.find((x) => x.review)?.review;
	items.push(btn(t("action.review", { state: review ? t(`review.${review}`) : "—" }), async () => {
		const enabled = review !== "on";
		for (const x of project.sessions) if (x.review && !x.basic) await postAction({ type: "review", sessionId: x.sessionId, enabled });
	}, { "aria-pressed": String(review === "on"), disabled: !review }));
	if (session.permission) {
		const rank = MODES.indexOf(session.permission);
		const sel = h("select", { "aria-label": t("perm.label") }, h("option", { selected: true }, session.permission), ...MODES.filter((x) => x !== session.permission).map((x) => h("option", { value: x }, t(rank >= 0 && MODES.indexOf(x) < rank ? "perm.lower" : "perm.raise", { mode: x }))));
		sel.addEventListener("change", async () => { const mode = sel.value; if (MODES.includes(mode) && mode !== session.permission) await postAction({ type: "permission", sessionId: session.sessionId, mode }); });
		items.push(h("label", {}, `${t("perm.label")} `, sel));
	}
	items.push(btn(`${t("action.help")} (?)`, () => openTour()));
	bar.replaceChildren(...items);
}

function selectRoom(room: RoomId, open: boolean): void {
	focusRoom = room;
	if (open) openRoom = room;
	render();
	if (open) $("room-title").focus({ preventScroll: true });
}

function closeRoom(): void {
	const back = openRoom;
	openRoom = undefined;
	render();
	if (back) (document.querySelector(`#roomnav [data-room="${back}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
}

function renderRooms(session: TowerSnapshot | undefined): void {
	const people = session ? occupants(session) : [];
	const hadFocus = (document.activeElement as HTMLElement | null)?.closest("#roomnav") ? (document.activeElement as HTMLElement).dataset["room"] : undefined;
	$("roomnav").replaceChildren(...ROOM_ORDER.map((room, i) => {
		const n = people.filter((p) => p.room === room).length;
		const b = document.createElement("button");
		b.type = "button";
		b.dataset["room"] = room;
		b.setAttribute("aria-pressed", String(room === (openRoom ?? focusRoom)));
		b.setAttribute("aria-label", `${t("room.open", { room: t(`room.${room}`) })}${n ? ` · ${n}` : ""}`);
		b.textContent = `${i + 1} · ${t(`room.${room}`)}${n ? ` (${n})` : ""}`;
		b.addEventListener("click", () => selectRoom(room, true));
		return b;
	}));
	if (hadFocus) (document.querySelector(`#roomnav [data-room="${hadFocus}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
}

function renderPanel(session: TowerSnapshot | undefined, floorNo: number): void {
	const panel = $("room-panel");
	panel.hidden = !session || !openRoom;
	if (!session || !openRoom) return;
	$("room-title").textContent = `${t(`room.${openRoom}`)} · ${t("floor", { n: floorNo + 1 })} · ${session.name}`;
	const here = occupants(session).filter((p) => p.room === openRoom);
	const body = $("room-body");
	const h2 = (tag: string, text: string, cls = "") => { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n; };
	const ul = document.createElement("ul");
	for (const p of here) {
		const li = h2("li", `${t(p.kind === "orchestrator" ? "role.orchestrator" : "role.helper")} · ${p.label}${p.waiting ? ` · ${t("waiting")}` : ""}`);
		const a = p.kind === "helper" ? session.subagents.find((x) => x.id === p.id) : undefined;
		if (a) {
			li.append(` · ${a.status}${a.lastStep ? ` · ${a.lastStep}` : ""}${session.basic ? "" : ` · ${money(a.cost)} · ${t("use.tokens", { n: a.tokens.toLocaleString() })}`}`);
			if (stopFailed === a.id) li.append(" · ", h("b", { class: "warn" }, t("helper.failed")));
			const running = a.status === "running" || a.status === "queued" || a.status === "waiting";
			if (running && !session.basic) {
				const armed = armedStop === a.id;
				const stop = h("button", { type: "button", class: armed ? "danger" : undefined }, t(armed ? "helper.confirm" : "helper.stop"));
				stop.addEventListener("click", async () => {
					if (!armed) { armedStop = a.id; render(); return; }
					armedStop = undefined;
					stopFailed = (await postAction({ type: "cancel-helper", sessionId: session.sessionId, helperId: a.id })) ? undefined : a.id;
					render();
				});
				li.append(" ", stop);
			}
		}
		ul.append(li);
	}
	const tasks = document.createElement("ul");
	for (const task of session.todos.filter((x) => x.status !== "dropped")) tasks.append(h2("li", `${task.title} · ${t(`status.${task.status}`)}`));
	const progress = todoProgress(session.todos);
	body.replaceChildren(
		h2("h3", t("room.here")),
		here.length ? ul : h2("p", t("room.empty"), "muted"),
		h2("h3", t("tasks.session")),
		h2("p", progress.total ? t("tasks", { done: progress.done, total: progress.total }) : t("tasks.none")),
		tasks,
		h2("p", t("tasks.scope"), "muted"),
		h2("p", `${t("cost")} ${money(session.cost.total)}`, "muted"),
	);
}

function connect(): void {
	let offlineTimer: number | undefined;
	const es = new EventSource("api/events");
	es.onmessage = (event: MessageEvent<string>) => {
		window.clearTimeout(offlineTimer);
		offlineTimer = undefined;
		$("offline").hidden = true;
		try {
			const body = JSON.parse(event.data) as { sessions?: TowerSnapshot[] };
			sessions = Array.isArray(body.sessions) ? body.sessions : [];
		} catch {
			return;
		}
		render();
		if (!toured && projects.length && !tourDismissed()) { toured = true; requestAnimationFrame(() => openTour()); }
	};
	es.onerror = () => {
		// the browser reconnects by itself; only a persistent loss is worth saying
		if (offlineTimer === undefined) offlineTimer = window.setTimeout(() => { $("offline").hidden = false; }, OFFLINE_AFTER_MS);
	};
}

function boot(): void {
	const languageSelect = $<HTMLSelectElement>("language");
	const themeSelect = $<HTMLSelectElement>("theme");
	setLocale(detectLocale(navigator.languages ?? [navigator.language], store("evol-tower-language")));
	const prefersDark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
	const theme = store("evol-tower-theme") === "dark" || (store("evol-tower-theme") === null && prefersDark) ? "dark" : "light";
	document.documentElement.dataset["theme"] = theme;
	languageSelect.value = getLocale();
	themeSelect.value = theme;
	applyI18n();
	languageSelect.addEventListener("change", () => { setLocale(languageSelect.value as Locale); store("evol-tower-language", languageSelect.value); applyI18n(); render(); });
	themeSelect.addEventListener("change", () => { document.documentElement.dataset["theme"] = themeSelect.value; store("evol-tower-theme", themeSelect.value); });
	$("room-close").addEventListener("click", closeRoom);
	addEventListener("keydown", (e) => {
		if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return;
		if (dialogOpen()) return;
		if (e.key === "?") { e.preventDefault(); openTour(); return; }
		const list = currentProject()?.sessions ?? [];
		const cur = list.find((x) => x.sessionId === selectedId);
		if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "t" || e.key === "T") && cur) { e.preventDefault(); openIntercom(cur, list.indexOf(cur)); return; }
		if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "n" || e.key === "N")) { const p = currentProject(); if (p) { e.preventDefault(); openNewFloor(p); } return; }
		if (e.altKey && /^[1-9]$/.test(e.key) && projects[Number(e.key) - 1]) { e.preventDefault(); current = projects[Number(e.key) - 1]!.cwd; selectedId = ""; render(); return; }
		if ((e.ctrlKey || e.metaKey) && /^[1-9]$/.test(e.key) && list[Number(e.key) - 1]) { e.preventDefault(); selectedId = list[Number(e.key) - 1]!.sessionId; render(); return; }
		if (e.altKey || e.ctrlKey || e.metaKey) return;
		if (/^[1-7]$/.test(e.key)) { selectRoom(ROOM_ORDER[Number(e.key) - 1]!, false); (document.querySelector(`#roomnav [data-room="${focusRoom}"]`) as HTMLElement | null)?.focus(); }
		else if (e.key === "Escape" && openRoom) closeRoom();
	});
	render();
	connect();
}

boot();
