import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { CONTRAST_RULES, contrast, themes } from "../docs/fusion/scripts/derivar-tema.mjs";

const root = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

// Roles Pi exige a un tema (los mismos que cubría el tema heredado).
const REQUIRED = ["accent", "border", "borderAccent", "borderMuted", "success", "error", "warning", "muted", "dim", "text", "thinkingText", "selectedBg", "userMessageBg", "userMessageText", "customMessageBg", "customMessageText", "customMessageLabel", "toolPendingBg", "toolSuccessBg", "toolErrorBg", "toolTitle", "toolOutput", "mdHeading", "mdLink", "mdLinkUrl", "mdCode", "mdCodeBlock", "mdCodeBlockBorder", "mdQuote", "mdQuoteBorder", "mdHr", "mdListBullet", "toolDiffAdded", "toolDiffRemoved", "toolDiffContext", "syntaxComment", "syntaxKeyword", "syntaxFunction", "syntaxVariable", "syntaxString", "syntaxNumber", "syntaxType", "syntaxOperator", "syntaxPunctuation", "thinkingOff", "thinkingMinimal", "thinkingLow", "thinkingMedium", "thinkingHigh", "thinkingXhigh", "bashMode"];

test("the package exposes the Evol themes to Pi and ships no Gentle theme", () => {
	const pkg = JSON.parse(read("package.json"));
	assert.ok(pkg.pi.themes.includes("./themes") && pkg.files.includes("themes/"));
	assert.deepEqual(readdirSync(join(root, "themes")).sort(), ["Evol-Light.json", "Evol.json"]);
});

test("the default theme is a theme the package ships", async () => {
	const { DEFAULT_THEME_NAME } = await import("../scripts/install-tui-mode-setting.mjs");
	const names = readdirSync(join(root, "themes")).map((f) => JSON.parse(read(`themes/${f}`)).name);
	assert.ok(names.includes(DEFAULT_THEME_NAME), `${DEFAULT_THEME_NAME} is one of ${names.join(", ")}`);
});

test("the theme files are exactly what the generator derives from the approved brand tokens", () => {
	for (const [path, theme] of Object.entries(themes())) assert.equal(read(path), `${JSON.stringify(theme, null, "\t")}\n`, `${path}: run docs/fusion/scripts/derivar-tema.mjs --write`);
});

test("each theme defines every role Pi requires, and every reference resolves", () => {
	for (const path of ["themes/Evol.json", "themes/Evol-Light.json"]) {
		const theme = JSON.parse(read(path));
		for (const key of REQUIRED) {
			assert.ok(key in theme.colors, `${path}: ${key}`);
			assert.ok(theme.colors[key] in theme.vars || /^#[0-9a-f]{6}$/i.test(theme.colors[key]), `${path}: ${key} -> ${theme.colors[key]}`);
		}
	}
});

test("the seven brand roles are used as the brand defines them (no invented base colors)", () => {
	const tokens = JSON.parse(read("assets/brand/14-minimal-line-art.tokens.json"));
	for (const [file, mode] of [["themes/Evol.json", "dark"], ["themes/Evol-Light.json", "light"]] as const) {
		const v = JSON.parse(read(file)).vars;
		const hex = (role: string) => tokens[mode][role].$value.hex.toLowerCase();
		assert.deepEqual([v.bg, v.bgElement, v.text, v.muted, v.border], [hex("canvas"), hex("surface"), hex("text"), hex("muted"), hex("border")], file);
	}
});

test("text and semantic colors meet WCAG contrast against their backgrounds in both modes", () => {
	for (const [path, theme] of Object.entries(themes())) {
		const v = (theme as { vars: Record<string, string> }).vars;
		for (const [fg, bg, min] of CONTRAST_RULES) {
			const ratio = contrast(v[fg], bg === "bg" ? v.bg : v[bg]);
			assert.ok(ratio >= min, `${path}: ${fg} on ${bg} is ${ratio.toFixed(2)}, needs ${min}`);
		}
	}
});

test("official brand assets are byte-identical to the approved hashes and the register matches the files", () => {
	const register = JSON.parse(read("assets/brand/BRAND_ASSETS.json"));
	const APPROVED: Record<string, string> = {
		"EVOL_LOGOTIPO_MASTER.svg": "327c8bcebe48ba4719af75acafef2ab3ce799877778720a2e654a35f2fff4cd6",
		"EVOL-O.svg": "f28c35d3f4019d22d67c685a1f079534e3577f6d7aacea911e47e9b8cbecd4f8",
		"EVOL_LOGOTIPO_BLANCO.png": "36e6cbd811ed24ec0c52beca72e517a9bc4d9784945c367bbacb9e402ce21db6",
		"EVOL_LOGOTIPO_NEGRO.png": "397a79a5894f37271e0f775b39c2655eeb3836ededc4369a97349cbac4d38360",
		"EVOL-O.png": "dc1161191ca2695e6ff5bc2e307c27e696a52ed7a00d6722f21c54534f4099e3",
	};
	for (const [file, hash] of Object.entries(APPROVED)) {
		assert.equal(createHash("sha256").update(readFileSync(join(root, "assets/brand", file))).digest("hex"), hash, `${file} must not change without the brand owner's approval`);
	}
	for (const asset of register.activos) assert.equal(createHash("sha256").update(readFileSync(join(root, "assets/brand", asset.archivo))).digest("hex"), asset.sha256, asset.archivo);
});

test("no Gentle logo or theme name remains in what ships", () => {
	assert.equal(existsSync(join(root, "assets/evol-driven-logo.svg")), false, "the provisional logo is gone");
	for (const file of ["README.md", "README.en.md", "package.json"]) assert.doesNotMatch(read(file), /evol-driven-logo\.svg|gentle-logo/i, file);
});
