// The conversation with one floor. Bound to a session; live updates rewrite the header and log only,
// so the form keeps its focus, caret and draft. Your message shows at once and waits until the session's own record of it arrives.
import { postAction } from "../api.ts";
import { h } from "../dom.ts";
import { t } from "../i18n.ts";
import { renderMarkdown } from "../markdown.ts";
import { money, sentMessage, settleOutbox, todoProgress, type Outgoing } from "../model.ts";
import type { TowerChatTurn, TowerSnapshot } from "../types.ts";
import { openDialog } from "./dialog.ts";

const outbox = new Map<string, Outgoing[]>();
/** Per session: chat turns that already acknowledged a delivered message, kept across renders. */
const consumed = new Map<string, Set<string>>();
const latest = new Map<string, { s: TowerSnapshot; floor: number }>();
const drawn = new WeakMap<HTMLElement, string>();

const dialog = (): HTMLDialogElement | null => document.getElementById("intercom") as HTMLDialogElement | null;
export const intercomSession = (): string | undefined => (dialog()?.open ? dialog()?.dataset["session"] : undefined);
const time = (at: number) => (at > 0 ? new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");

function bubble(role: "you" | "agent", body: Node, meta: string, extra = ""): HTMLElement {
	return h("div", { class: `m ${role}${extra}` }, h("small", {}, `${t(role === "you" ? "ic.you" : "ic.agent")}${meta ? ` · ${meta}` : ""}`), body);
}

function logNodes(s: TowerSnapshot): { key: string; nodes: HTMLElement[] } {
	const chat = s.chat ?? [];
	// Older publishers send only the latest words: show them as the one agent turn there is.
	const turns: TowerChatTurn[] = s.chat ? chat : s.said ? [{ role: "agent", text: s.said, at: 0 }] : [];
	let used = consumed.get(s.sessionId);
	if (!used) consumed.set(s.sessionId, (used = new Set()));
	const { keep, show } = settleOutbox(outbox.get(s.sessionId) ?? [], chat, used);
	outbox.set(s.sessionId, keep);
	const items: Array<{ at: number; node: () => HTMLElement; key: string }> = [
		...turns.map((x) => ({ at: x.at, key: `${x.role}|${x.at}|${x.text}`, node: () => {
			if (x.role === "you") return bubble("you", h("p", {}, x.text), time(x.at));
			const body = h("div"); body.innerHTML = renderMarkdown(x.text); // escape-first renderer
			return bubble("agent", body, time(x.at));
		} })),
		...show.map((o) => ({ at: o.at, key: `out|${o.at}|${o.state}|${o.text}`, node: () => bubble("you", h("p", {}, o.text), t(`ic.${o.state}`), o.state === "failed" ? " failed" : " pending") })),
	].sort((a, b) => a.at - b.at);
	const nodes: HTMLElement[] = [];
	if (s.omitted?.chat) nodes.push(h("div", { class: "m muted" }, h("small", {}, t("ic.earlier"))));
	nodes.push(...(items.length ? items.map((i) => i.node()) : [h("div", { class: "m muted" }, t("ic.empty"))]));
	if (s.waiting) nodes.push(h("div", { class: "waiting" }, `? ${t("ic.waiting")}`));
	const notice = s.notice && (s.notice.ok ? s.notice.text.split(" · ").filter((x) => x !== "Message delivered").join(" · ") : s.notice.text);
	if (notice && s.notice) nodes.push(h("div", { class: `notice ${s.notice.ok ? "ok" : "bad"}` }, notice));
	return { key: `${items.map((i) => i.key).join("\n")}#${s.waiting}#${notice}#${s.omitted?.chat}`, nodes };
}

function paint(d: HTMLElement, s: TowerSnapshot, floor: number, toEnd: boolean): void {
	const prog = todoProgress(s.todos);
	d.querySelector("#intercom-head")!.textContent = `${t("floor", { n: floor + 1 })} · ${s.name} · ${money(s.cost.total)}${prog.now ? ` · ${t("ic.now", { task: prog.now.title })}` : ""}`;
	d.querySelector("textarea")!.placeholder = t("ic.placeholder", { n: floor + 1 });
	const log = d.querySelector<HTMLElement>(".log")!;
	const { key, nodes } = logNodes(s);
	if (key === drawn.get(log) && !toEnd) return;
	const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
	drawn.set(log, key);
	log.replaceChildren(...nodes);
	if (toEnd || atEnd) log.scrollTop = log.scrollHeight;
}

export function openIntercom(s: TowerSnapshot, floor: number): void {
	if (s.basic) return; // a basic floor takes no actions
	latest.set(s.sessionId, { s, floor });
	const box = h("textarea", { id: "say", rows: "2" });
	const form = h("form", { class: "say" }, h("label", { class: "sr", for: "say" }, t("ic.title", { n: floor + 1 })), box, h("button", { class: "primary" }, t("ic.send")));
	box.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } e.stopPropagation(); });
	form.addEventListener("submit", async (e) => {
		e.preventDefault();
		const text = box.value.trim();
		if (!text) return;
		box.value = "";
		// Turns already in the chat when sending can never be this message's echo.
		const out: Outgoing = { ...sentMessage(text, Date.now(), latest.get(s.sessionId)?.s.chat ?? []), state: "sending" };
		outbox.set(s.sessionId, [...(outbox.get(s.sessionId) ?? []), out].slice(-8));
		const refresh = () => { const now = latest.get(s.sessionId); const d = dialog(); if (now && d && intercomSession() === s.sessionId) paint(d, now.s, now.floor, true); };
		refresh();
		out.state = (await postAction({ type: "message", sessionId: s.sessionId, text })) ? "sent" : "failed";
		refresh();
	});
	const body = h("div", {}, h("p", { id: "intercom-head", class: "muted" }), h("div", { class: "log", role: "log", "aria-live": "polite" }), form);
	const d = openDialog("intercom", t("ic.title", { n: floor + 1 }), s.project.name, body, true);
	d.dataset["session"] = s.sessionId;
	paint(d, s, floor, true);
	box.focus();
}

/** Called on every live update: refreshes the open conversation, or closes it when its session left. */
export function refreshIntercom(s: TowerSnapshot | undefined, floor: number): void {
	const d = dialog();
	if (!d?.open) return;
	if (!s || s.basic) { d.close(); return; }
	latest.set(s.sessionId, { s, floor });
	if (d.dataset["session"] === s.sessionId) paint(d, s, floor, false);
}
