#!/usr/bin/env node
// Deriva los temas de terminal (themes/Evol.json y themes/Evol-Light.json) desde los tokens aprobados del tema
// 14-minimal-line-art (assets/brand/14-minimal-line-art.tokens.json).
//
// Los siete roles de la marca (canvas, surface, text, muted, accent, onAccent, border) se usan TAL CUAL.
// Un tema de terminal necesita unos 49 roles: los que la marca no define (éxito, error, sintaxis, fondos de
// herramienta, etc.) se DERIVAN aquí con tono fijo y luminosidad resuelta para alcanzar el contraste mínimo
// WCAG contra el fondo. Todo lo derivado queda marcado como tal y esperando la aprobación del propietario.
// El único color extra tomado de la marca es el ámbar de Buddy (#FFB300, estado de aprobación pendiente).
//
// Uso: node docs/fusion/scripts/derivar-tema.mjs --write | --check
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const tokens = JSON.parse(readFileSync(join(root, "assets/brand/14-minimal-line-art.tokens.json"), "utf8"));
const BUDDY_AMBER = "#ffb300"; // BRAND_MANIFEST: Buddy en estado de intervención humana

const hex = (c) => c.$value.hex.toLowerCase();
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const toHex = (v) => `#${v.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, "0")).join("")}`;
const lin = (x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const luminance = (h) => { const [r, g, b] = rgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (a, b, t) => toHex(rgb(a).map((x, i) => x * (1 - t) + rgb(b)[i] * t));

function hslToHex(h, s, l) {
	const k = (n) => (n + h / 30) % 12;
	const a = s * Math.min(l, 1 - l);
	const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
	return toHex([f(0), f(8), f(4)]);
}

// Luminosidad más cercana al fondo que alcanza `min` de contraste (búsqueda binaria en la dirección que se aleja del fondo).
function solve(hue, sat, bg, min, dark) {
	let lo = dark ? 0.2 : 0.02, hi = dark ? 0.98 : 0.8;
	for (let i = 0; i < 40; i++) {
		const mid = (lo + hi) / 2;
		const ok = contrast(hslToHex(hue, sat, mid), bg) >= min;
		if (dark) ok ? (hi = mid) : (lo = mid); else ok ? (lo = mid) : (hi = mid);
	}
	return hslToHex(hue, sat, dark ? hi : lo);
}

function build(mode) {
	const dark = mode === "dark";
	const t = Object.fromEntries(Object.entries(tokens[mode]).map(([k, v]) => [k, hex(v)]));
	const bg = t.canvas;
	const bgElement = t.surface;
	const need = (hue, sat, min = 4.5) => solve(hue, sat, bg, min, dark);
	// El acento de marca del modo claro (#365568) es un azul acero: su tono guía el azul de la interfaz.
	const brandBlue = hex(tokens.light.accent);
	const blue = dark ? need(205, 0.42) : brandBlue;
	const v = {
		bg, bgPanel: bg, bgElement, userMessageBg: bgElement,
		bgSubtle: mix(bg, bgElement, 0.5), surfaceLine: mix(bg, bgElement, 0.5),
		border: t.border, borderSubtle: mix(bg, t.border, 0.38),
		text: t.text, muted: t.muted, dim: mix(t.muted, bg, dark ? 0.4 : 0.35),
		disabled: mix(t.muted, bg, 0.55),
		accent: dark ? t.accent : t.accent, blue, secondary: need(225, 0.3), heading: dark ? t.text : t.accent,
		syntaxComment: mix(t.muted, bg, dark ? 0.3 : 0.2), syntaxKeyword: need(285, 0.32), syntaxFunction: need(262, 0.4),
		syntaxString: need(38, 0.42), syntaxNumber: need(140, 0.3), syntaxType: need(192, 0.36), syntaxPunctuation: mix(t.muted, bg, 0.15),
		green: need(140, 0.3), warning: dark ? BUDDY_AMBER : need(38, 0.9), red: need(2, 0.5),
		brightBlack: mix(t.muted, bg, 0.3), brightGreen: need(140, 0.38), brightYellow: dark ? BUDDY_AMBER : need(38, 0.9),
		brightPurple: need(262, 0.42), brightMagenta: need(285, 0.38), brightBlue: need(205, 0.5),
		selection: mix(bgElement, t.border, 0.3),
	};
	v.toolSuccessBg = mix(bg, v.green, 0.14);
	v.toolErrorBg = mix(bg, v.red, 0.16);
	v.toolPendingBg = v.bgSubtle;
	v.infoBg = v.bgSubtle;
	return v;
}

// Misma forma (claves y referencias) que el tema heredado de Pi: solo cambian los valores.
const COLORS = {
	accent: "blue", border: "border", borderAccent: "blue", borderMuted: "borderSubtle", success: "green", error: "red", warning: "warning",
	muted: "muted", dim: "dim", text: "text", thinkingText: "muted", selectedBg: "selection", userMessageBg: "userMessageBg",
	userMessageText: "text", customMessageBg: "bgSubtle", customMessageText: "text", customMessageLabel: "blue",
	toolPendingBg: "toolPendingBg", toolSuccessBg: "toolSuccessBg", toolErrorBg: "toolErrorBg", toolTitle: "blue", toolOutput: "text",
	mdHeading: "heading", mdLink: "blue", mdLinkUrl: "muted", mdCode: "green", mdCodeBlock: "text", mdCodeBlockBorder: "borderSubtle",
	mdQuote: "warning", mdQuoteBorder: "borderSubtle", mdHr: "muted", mdListBullet: "blue", toolDiffAdded: "green", toolDiffRemoved: "red",
	toolDiffContext: "muted", syntaxComment: "syntaxComment", syntaxKeyword: "syntaxKeyword", syntaxFunction: "syntaxFunction",
	syntaxVariable: "text", syntaxString: "syntaxString", syntaxNumber: "syntaxNumber", syntaxType: "syntaxType", syntaxOperator: "warning",
	syntaxPunctuation: "syntaxPunctuation", thinkingOff: "borderSubtle", thinkingMinimal: "dim", thinkingLow: "muted", thinkingMedium: "blue",
	thinkingHigh: "blue", thinkingXhigh: "secondary", bashMode: "blue",
};

// Pares (texto, fondo) que deben cumplir el contraste mínimo, y ese mínimo.
export const CONTRAST_RULES = [
	...["text", "muted", "blue", "green", "red", "warning", "heading", "secondary", "syntaxKeyword", "syntaxFunction", "syntaxString", "syntaxNumber", "syntaxType", "syntaxPunctuation"].map((k) => [k, "bg", 4.5]),
	["text", "bgElement", 4.5], ["text", "selection", 4.5], ["text", "toolSuccessBg", 4.5], ["text", "toolErrorBg", 4.5], ["muted", "bgElement", 4.5],
	["syntaxComment", "bg", 3.5], ["dim", "bg", 3], ["border", "bg", 2.5],
];

export function themes() {
	const make = (mode, name) => {
		const vars = build(mode);
		return { $schema: "https://raw.githubusercontent.com/earendil-works/pi-mono/main/packages/coding-agent/src/modes/interactive/theme/theme-schema.json", name, vars, colors: COLORS, export: { pageBg: "bg", cardBg: "bgElement", infoBg: "infoBg" } };
	};
	return { "themes/Evol.json": make("dark", "Evol"), "themes/Evol-Light.json": make("light", "Evol Light") };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const mode = process.argv[2];
	if (mode !== "--write" && mode !== "--check") throw new Error("uso: derivar-tema.mjs --write|--check");
	let drift = false;
	for (const [path, theme] of Object.entries(themes())) {
		const text = `${JSON.stringify(theme, null, "\t")}\n`;
		if (mode === "--write") writeFileSync(join(root, path), text);
		else if (readFileSync(join(root, path), "utf8") !== text) { console.error(`${path} no coincide con el generador`); drift = true; }
	}
	if (drift) process.exitCode = 1;
}
