// E2: updates stay off until publication is authorized (D21, T28). The default package is private and
// unpublished, so there is no release channel to update from; every path that would query a release
// source or install a newer version is refused unless the person explicitly allows it.
export const ALLOW_UPDATES_ENV = "EVOL_DRIVEN_ALLOW_UPDATES";

export function updatesAllowed(env: Readonly<Record<string, string | undefined>>): boolean {
	return env[ALLOW_UPDATES_ENV] === "1";
}

export const UPDATES_DISABLED_MESSAGE =
	`evol-driven: updates are disabled until publication is authorized (this build is private and has no release channel). Set ${ALLOW_UPDATES_ENV}=1 only for development.`;
