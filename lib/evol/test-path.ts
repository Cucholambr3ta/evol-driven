/** True for a path that is a test (a `tests/` or `__tests__/` folder, or a `.test`/`.spec` file). */
export function isTestPath(rel: string): boolean {
	return /(^|\/)(tests?|__tests__)\//i.test(rel) || /\.(test|spec)\.[cm]?[tj]sx?$/.test(rel);
}
