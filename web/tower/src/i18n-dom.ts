// DOM side of the es/en layer: kept apart so i18n.ts stays loadable without a DOM.
import { getLocale, t, type Key } from "./i18n.ts";

/** Fills every [data-i] text and [data-i-label] aria-label under `root`. */
export function applyI18n(root: ParentNode = document): void {
	document.documentElement.lang = getLocale();
	for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-i]"))) el.textContent = t(el.dataset["i"] as Key);
	for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-i-label]"))) el.setAttribute("aria-label", t(el.dataset["iLabel"] as Key));
	document.title = t("doc.title");
}
