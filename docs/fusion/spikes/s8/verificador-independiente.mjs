// S8: verificador independiente del gate-log de evol 0.5 (no importa nada del origen).
// Uso: node verificador-independiente.mjs <gate-log.jsonl> <clave-hex>
import { readFileSync } from "node:fs";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const [logFile, keyHex] = process.argv.slice(2);
const key = Buffer.from(keyHex.trim(), "hex");
const sha = (s) => createHash("sha256").update(s).digest("hex");
const sorted = (a) => Object.fromEntries(Object.entries(a).sort(([x], [y]) => x.localeCompare(y)));
const canonical = (e) => JSON.stringify({
	seq: e.seq, timestamp: e.timestamp, phase: e.phase, approver: e.approver, action: e.action,
	anulacion: e.anulacion, ciclo: e.ciclo, artifacts: sorted(e.artifacts), nonce: e.nonce, previous_hash: e.previous_hash,
});
const entries = readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
let prev = "0".repeat(64);
for (const [i, e] of entries.entries()) {
	if (e.seq !== i) { console.log(JSON.stringify({ ok: false, reason: "secuencia", seq: i })); process.exit(1); }
	if (e.previous_hash !== prev) { console.log(JSON.stringify({ ok: false, reason: "cadena", seq: i })); process.exit(1); }
	const c = canonical(e);
	if (sha(c) !== e.payload_hash) { console.log(JSON.stringify({ ok: false, reason: "contenido", seq: i })); process.exit(1); }
	const exp = Buffer.from(createHmac("sha256", key).update(c).digest("base64"));
	const act = Buffer.from(e.signature);
	if (exp.length !== act.length || !timingSafeEqual(exp, act)) { console.log(JSON.stringify({ ok: false, reason: "firma", seq: i })); process.exit(1); }
	prev = sha(JSON.stringify({ payload_hash: e.payload_hash, signature: e.signature }));
}
console.log(JSON.stringify({ ok: true, entradas: entries.length }));
