import { h } from "../dom.ts";
import { t } from "../i18n.ts";
import { money, spend } from "../model.ts";
import type { Project } from "../types.ts";
import { openDialog } from "./dialog.ts";

const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

export function openConsumption(projects: readonly Project[]): void {
	const s = spend(projects);
	const row = (label: string, sub: string, value: string) => h("div", { class: "r" }, h("span", {}, label, " ", h("small", {}, sub)), h("span", {}, value));
	const section = (title: string, rows: HTMLElement[]) => h("section", {}, h("h3", {}, title), ...(rows.length ? rows : [h("p", { class: "muted" }, t("use.none"))]));
	openDialog("consumption", t("use.title"), t("use.sub", { n: s.sessions }), h("div", { class: "receipt" },
		section(t("use.models"), s.models.map((m) => row(m.model, t("use.tokens", { n: k(m.tokens) }), money(m.cost)))),
		section(t("use.projects"), s.projects.map((p) => row(p.id, t("use.floors", { n: p.floors }), money(p.cost)))),
		section(t("use.sessions"), s.perSession.map((x) => row(x.name, x.project, money(x.cost)))),
		h("div", { class: "r tot" }, h("span", {}, t("use.total")), h("span", {}, money(s.total)))));
}
