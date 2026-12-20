import { h } from "../dom.ts";
import { t, type Key } from "../i18n.ts";
import { openDialog } from "./dialog.ts";

const KEY = "evol-tower-tour";
const STEPS = 5;
export function tourDismissed(): boolean {
	try { return localStorage.getItem(KEY) === "off"; } catch { return false; }
}
function remember(off: boolean): void {
	try { if (off) localStorage.setItem(KEY, "off"); else localStorage.removeItem(KEY); } catch { /* private mode: it just shows again */ }
}

export function openTour(): void {
	let step = 1;
	const never = h("input", { type: "checkbox", id: "tour-never" });
	never.checked = tourDismissed();
	never.addEventListener("change", () => remember(never.checked));
	const title = h("h3");
	const text = h("p");
	const count = h("p", { class: "muted" });
	const back = h("button", { type: "button" }, t("tour.back"));
	const next = h("button", { type: "button", class: "primary" });
	const body = h("div", { class: "tour" }, count, title, text, h("label", {}, never, " ", t("tour.never")), h("div", { class: "row" }, back, next));
	const d = openDialog("tour", t("action.help"), "", body);
	const paint = () => {
		count.textContent = t("tour.step", { n: step, total: STEPS });
		title.textContent = t(`tour.${step}.title` as Key);
		text.textContent = t(`tour.${step}.text` as Key);
		back.disabled = step === 1;
		next.textContent = t(step === STEPS ? "tour.done" : "tour.next");
	};
	back.addEventListener("click", () => { step -= 1; paint(); });
	next.addEventListener("click", () => { if (step === STEPS) d.close(); else { step += 1; paint(); } });
	paint();
	next.focus();
}
