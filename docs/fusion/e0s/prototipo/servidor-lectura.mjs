// Canal agente→controlador: SOLO lectura (status/verify). Cualquier otra operación (approve/next) se rechaza (T02).
import { createServer } from "node:net";
import { rmSync } from "node:fs";
import { verify } from "./controlador.mjs";
export function serve(sock, state, id, ws) {
	rmSync(sock, { force: true });
	const s = createServer((c) => {
		let buf = ""; c.on("data", (d) => { buf += d; if (!buf.includes("\n")) return;
			const op = buf.trim().split(" ")[0];
			const r = op === "status" || op === "verify" ? verify(state, id, ws) : { ok: false, reason: `operación no permitida por este canal: ${op}` };
			c.end(JSON.stringify(r) + "\n"); });
	});
	s.listen(sock); return s;
}
