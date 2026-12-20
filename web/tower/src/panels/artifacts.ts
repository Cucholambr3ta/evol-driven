import { artifactUrl } from "../api.ts";
import { h } from "../dom.ts";
import { t } from "../i18n.ts";
import { renderMarkdown } from "../markdown.ts";
import type { TowerArtifact, TowerSnapshot } from "../types.ts";
import { openDialog } from "./dialog.ts";

let mermaidReady: Promise<typeof import("mermaid")["default"]> | undefined;

/** Mermaid runs with securityLevel strict; its SVG goes in as an image so the page's strict CSP (no inline styles) never breaks it. */
async function renderDiagram(source: string): Promise<string> {
	mermaidReady ??= import("mermaid").then((m) => {
		m.default.initialize({ startOnLoad: false, securityLevel: "strict", theme: document.documentElement.dataset["theme"] === "dark" ? "dark" : "default" });
		return m.default;
	});
	const mermaid = await mermaidReady;
	const { svg } = await mermaid.render(`mmd-${Date.now()}`, source);
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export async function openArtifact(s: TowerSnapshot, a: TowerArtifact): Promise<void> {
	const url = artifactUrl(s.sessionId, a.path);
	const name = a.path.split("/").pop() ?? a.path;
	const paper = h("div", { class: "paper" }, t("art.loading"));
	openDialog("viewer", name, `${t(`kind.${a.kind}`)} · ${s.name}`, paper, true);
	try {
		if (a.kind === "image") { paper.replaceChildren(h("img", { src: url, alt: name })); return; }
		const r = await fetch(url);
		if (!r.ok) throw new Error(String(r.status));
		const text = await r.text();
		if (a.kind === "doc") { paper.innerHTML = renderMarkdown(text); return; } // escape-first renderer
		paper.replaceChildren(h("img", { src: await renderDiagram(text), alt: name, class: "diagram" }));
	} catch {
		paper.replaceChildren(h("p", { class: "muted" }, t("art.error")));
	}
}

export function openArtifacts(s: TowerSnapshot): void {
	const items = s.artifacts ?? [];
	const list = h("ul", { class: "files" }, ...items.map((a) => {
		const b = h("button", { type: "button" }, h("span", { class: `kind ${a.kind}` }, t(`kind.${a.kind}`)), ` ${a.path.split("/").slice(-2).join("/")}`);
		b.addEventListener("click", () => void openArtifact(s, a));
		return h("li", {}, b);
	}));
	openDialog("artifacts", t("art.title"), `${s.name} · ${t("art.newest")}`, items.length ? list : h("p", { class: "muted" }, t("art.empty")));
}
