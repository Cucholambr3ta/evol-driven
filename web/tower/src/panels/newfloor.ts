import { postAction } from "../api.ts";
import { h } from "../dom.ts";
import { t } from "../i18n.ts";
import type { Project } from "../types.ts";
import { openDialog } from "./dialog.ts";

export function openNewFloor(project: Project): void {
	const box = h("textarea", { id: "nf-prompt", rows: "4", placeholder: t("nf.placeholder") });
	const status = h("span", { class: "status", role: "status" });
	const submit = h("button", { class: "primary" }, t("nf.open"));
	const form = h("form", { class: "newfloor" },
		h("label", { for: "nf-prompt" }, t("nf.label"), " ", h("small", {}, t("nf.opt"))), box,
		h("p", { class: "muted" }, t("nf.note", { cwd: project.cwd })), h("div", { class: "row" }, status, submit));
	const d = openDialog("new-floor", t("nf.title"), t("nf.sub", { project: project.id }), form);
	box.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) form.requestSubmit(); e.stopPropagation(); });
	form.addEventListener("submit", async (e) => {
		e.preventDefault();
		if (submit.disabled) return; // one request at a time: every accepted one opens another terminal
		submit.disabled = true;
		const prompt = box.value.trim();
		status.textContent = t("nf.opening");
		const ok = await postAction({ type: "new-floor", project: project.cwd, ...(prompt ? { prompt } : {}) });
		status.textContent = t(ok ? "nf.ok" : "nf.fail");
		if (ok) setTimeout(() => d.close(), 1500); else submit.disabled = false;
	});
	box.focus();
}
