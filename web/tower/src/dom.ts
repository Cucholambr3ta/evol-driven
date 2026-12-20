// Tiny element builder: text goes in as text, never as markup.
type Props = Record<string, string | boolean | undefined>;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Array<Node | string | undefined>): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	for (const [k, v] of Object.entries(props)) {
		if (v === undefined || v === false) continue;
		if (k === "class") node.className = String(v);
		else node.setAttribute(k, v === true ? "" : v);
	}
	for (const kid of kids) if (kid !== undefined) node.append(kid);
	return node;
}
