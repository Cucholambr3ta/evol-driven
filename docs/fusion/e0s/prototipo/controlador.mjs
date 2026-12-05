// E0-S prototipo del controlador confiable. NO es código de producto: demuestra la arquitectura (D22–D25, D40).
// Corre FUERA del sandbox. Custodia: clave, ancla de rollback, bloqueo. Formato del gate-log = evol 0.5 (D20).
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { appendFileSync, closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";

const GENESIS = "0".repeat(64);
const sha = (s) => createHash("sha256").update(s).digest("hex");
const sorted = (a) => Object.fromEntries(Object.entries(a).sort(([x], [y]) => x.localeCompare(y)));
const canonical = (e) => JSON.stringify({ seq: e.seq, timestamp: e.timestamp, phase: e.phase, approver: e.approver, action: e.action, anulacion: e.anulacion, ciclo: e.ciclo, artifacts: sorted(e.artifacts), nonce: e.nonce, previous_hash: e.previous_hash });
const entryHash = (e) => sha(JSON.stringify({ payload_hash: e.payload_hash, signature: e.signature }));
const sign = (key, c) => createHmac("sha256", key).update(c).digest("base64");
const eq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

// Directorios del controlador (fuera del workspace y del sandbox, D41).
const keyFile = (state, id) => join(state, "keys", `${id}.key`);
const anchorFile = (state, id) => join(state, "anclas", `${id}.json`);
const intentFile = (state, id) => join(state, "anclas", `${id}.intent.json`);
const lockFile = (state, id) => join(state, "anclas", `${id}.lock`);
const logFile = (ws) => join(ws, ".evol", "gate-log.jsonl");

function fsyncPath(p) { const fd = openSync(p, "r"); try { fsyncSync(fd); } finally { closeSync(fd); } }
function atomicWrite(p, data) { mkdirSync(dirname(p), { recursive: true }); const t = `${p}.${process.pid}.tmp`; writeFileSync(t, data); fsyncPath(t); renameSync(t, p); }

export function initProject(state, id) {
	mkdirSync(join(state, "keys"), { recursive: true, mode: 0o700 }); mkdirSync(join(state, "anclas"), { recursive: true, mode: 0o700 });
	if (!existsSync(keyFile(state, id))) writeFileSync(keyFile(state, id), randomBytes(32).toString("hex"), { mode: 0o600 });
}
const readKey = (state, id) => Buffer.from(readFileSync(keyFile(state, id), "utf8").trim(), "hex");
const readLog = (ws) => (existsSync(logFile(ws)) ? readFileSync(logFile(ws), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const readAnchor = (state, id) => (existsSync(anchorFile(state, id)) ? JSON.parse(readFileSync(anchorFile(state, id), "utf8")) : null);

// Bloqueo exclusivo con O_EXCL y reclamación de bloqueos huérfanos (proceso muerto).
export function withLock(state, id, fn) {
	const lf = lockFile(state, id);
	for (let i = 0; i < 400; i++) {
		try { const fd = openSync(lf, "wx"); writeFileSync(fd, String(process.pid)); closeSync(fd); break; }
		catch (e) {
			if (e.code !== "EEXIST") throw e;
			const pid = Number(readFileSync(lf, "utf8") || 0);
			let vivo = true; try { process.kill(pid, 0); } catch { vivo = false; }
			if (!vivo) { try { rmSync(lf); } catch {} continue; }
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
			if (i === 399) throw new Error("bloqueo ocupado");
		}
	}
	try { return fn(); } finally { rmSync(lf, { force: true }); }
}

// Verificación = cadena heredada + ancla. Un log más corto que el ancla, o con otro hash en su seq, es BLOQUEO (T06/T07).
export function verify(state, id, ws) {
	const key = readKey(state, id), log = readLog(ws);
	let prev = GENESIS;
	for (const [i, e] of log.entries()) {
		if (e.seq !== i) return { ok: false, reason: "secuencia", seq: i };
		if (e.previous_hash !== prev) return { ok: false, reason: "cadena", seq: i };
		const c = canonical(e);
		if (sha(c) !== e.payload_hash) return { ok: false, reason: "contenido", seq: i };
		if (!eq(sign(key, c), e.signature)) return { ok: false, reason: "firma", seq: i };
		prev = entryHash(e);
	}
	const a = readAnchor(state, id);
	if (a) {
		if (!eq(sign(key, `${a.seq}:${a.hash}`), a.mac)) return { ok: false, reason: "ancla alterada" };
		if (log.length === 0 || log.length - 1 < a.seq) return { ok: false, reason: "rollback: log más corto que el ancla", anclaSeq: a.seq, logSeq: log.length - 1 };
		if (entryHash(log[a.seq]) !== a.hash) return { ok: false, reason: "rollback: el log no coincide con el ancla", seq: a.seq };
	}
	return { ok: true, entradas: log.length };
}

// Recuperación tras caída (T09): una intención pendiente se resuelve contra el log.
export function recover(state, id, ws) {
	const f = intentFile(state, id); if (!existsSync(f)) return { recuperado: false };
	const intent = JSON.parse(readFileSync(f, "utf8")), log = readLog(ws), key = readKey(state, id);
	const e = log[intent.seq];
	if (e && entryHash(e) === intent.hash) setAnchor(state, id, key, intent.seq, intent.hash); // el log llegó a escribirse: completar el ancla
	rmSync(f, { force: true });
	return { recuperado: true, completado: !!(e && entryHash(e) === intent.hash) };
}
function setAnchor(state, id, key, seq, hash) { atomicWrite(anchorFile(state, id), JSON.stringify({ seq, hash, mac: sign(key, `${seq}:${hash}`) })); }

// Instantánea de artefactos en un directorio del controlador: se hashea la COPIA, no el original (cierra el TOCTOU).
export function snapshot(state, id, ws, rels) {
	const dir = join(state, "snapshots", `${id}-${Date.now()}-${randomBytes(4).toString("hex")}`); mkdirSync(dir, { recursive: true });
	const artifacts = {};
	for (const rel of rels) { const dst = join(dir, rel); mkdirSync(dirname(dst), { recursive: true }); copyFileSync(join(ws, rel), dst); artifacts[rel] = sha(readFileSync(dst)); }
	return { dir, artifacts };
}

// Aprobación (núcleo). La TTY y la confirmación escrita las exige el CLI (approve-cli.mjs), no esta función.
// `crashAfter`: solo para pruebas de recuperación ("intent" | "log").
export function approve(state, id, ws, { phase, approver, artifacts, anulacion, ciclo, crashAfter }) {
	return withLock(state, id, () => {
		recover(state, id, ws);
		const v = verify(state, id, ws); if (!v.ok) throw Object.assign(new Error(`BLOQUEO: ${v.reason}`), { verify: v });
		const key = readKey(state, id), log = readLog(ws), last = log[log.length - 1];
		const base = { seq: log.length, timestamp: new Date().toISOString(), phase, approver, action: "approved", ...(anulacion ? { anulacion } : {}), ...(ciclo ? { ciclo } : {}), artifacts: sorted(artifacts), nonce: randomBytes(16).toString("base64"), previous_hash: last ? entryHash(last) : GENESIS };
		const c = canonical(base), entry = { ...base, payload_hash: sha(c), signature: sign(key, c) };
		atomicWrite(intentFile(state, id), JSON.stringify({ seq: entry.seq, hash: entryHash(entry) }));
		if (crashAfter === "intent") throw new Error("CAÍDA simulada tras la intención");
		mkdirSync(dirname(logFile(ws)), { recursive: true }); appendFileSync(logFile(ws), `${JSON.stringify(entry)}\n`); fsyncPath(logFile(ws));
		if (crashAfter === "log") throw new Error("CAÍDA simulada tras el log");
		setAnchor(state, id, key, entry.seq, entryHash(entry)); rmSync(intentFile(state, id), { force: true });
		return entry;
	});
}
