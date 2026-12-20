import { t } from "../i18n.ts";
import { h } from "../dom.ts";

/** A native modal <dialog>: focus trap, Esc and inert background come from the platform. */
export function openDialog(id: string, title: string, sub: string, body: Node, wide = false): HTMLDialogElement {
	document.getElementById(id)?.remove();
	const before = document.activeElement as HTMLElement | null;
	const close = h("button", { type: "button", class: "x", "aria-label": t("close") }, "✕");
	const d = h("dialog", { id, class: wide ? "wide" : undefined, "aria-labelledby": `${id}-title` },
		h("header", {}, h("h2", { id: `${id}-title` }, title), h("small", {}, sub), close), h("div", { class: "body" }, body));
	close.addEventListener("click", () => d.close());
	d.addEventListener("close", () => { d.remove(); before?.focus?.({ preventScroll: true }); });
	document.body.append(d);
	d.showModal();
	return d;
}
export const dialogOpen = (): boolean => document.querySelector("dialog[open]") !== null;
