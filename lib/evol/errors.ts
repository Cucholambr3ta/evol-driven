import { t } from "./i18n.ts";
import type { Params } from "../i18n/index.ts";

/** An error whose message is meant to be shown to the person: `code` is the catalog key, the message is translated. */
export class UserError extends Error {
	code: string;
	params: Params;
	constructor(code: string, params: Params = {}) {
		super(t(code, params));
		this.name = "UserError";
		this.code = code;
		this.params = params;
	}
}

/** Raised when an act that only a person may perform runs without an interactive terminal. */
export class NotInteractiveError extends UserError {
	constructor() {
		super("error.not_interactive");
		this.name = "NotInteractiveError";
	}
}

/** The gate, its anchor or a protected file failed an integrity check: nothing may advance. `reason` is a catalog key. */
export class GateBlockedError extends UserError {
	reason: string;
	reasonParams: Params;
	constructor(reason: string, reasonParams: Params = {}) {
		super("gate.blocked", { reason: t(reason, reasonParams) });
		this.name = "GateBlockedError";
		this.reason = reason;
		this.reasonParams = reasonParams;
	}
}
