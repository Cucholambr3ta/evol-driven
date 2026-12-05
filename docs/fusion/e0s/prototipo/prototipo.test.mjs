import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { initProject, approve, verify, recover, snapshot } from "./controlador.mjs";
import { serve } from "./servidor-lectura.mjs";

const here = import.meta.dirname, NODE = process.execPath, NODEDIR = dirname(dirname(NODE));
const lab = process.env.EVOL_LAB_TMP ?? tmpdir();
function proyecto() {
	const t = mkdtempSync(join(lab, "e0s-")), state = join(t, "controlador"), ws = join(t, "ws"), id = "proyecto-1";
	mkdirSync(join(ws, ".evol"), { recursive: true }); mkdirSync(join(ws, "docs"), { recursive: true });
	writeFileSync(join(ws, "docs", "briefing.md"), "contenido v1"); writeFileSync(join(ws, "evol.config.json"), "{}");
	initProject(state, id); return { t, state, ws, id };
}
const aprobar = (p, phase = "briefing", extra = {}) => approve(p.state, p.id, p.ws, { phase, approver: "persona", artifacts: snapshot(p.state, p.id, p.ws, ["docs/briefing.md"]).artifacts, ...extra });
const BW = (p, sock) => ["--unshare-all", "--die-with-parent", "--new-session", "--ro-bind", "/usr", "/usr", "--symlink", "usr/bin", "/bin", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64",
	"--ro-bind", NODEDIR, NODEDIR, "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--bind", p.ws, p.ws, "--ro-bind", join(p.ws, ".evol"), join(p.ws, ".evol"), "--ro-bind", join(p.ws, "evol.config.json"), join(p.ws, "evol.config.json"),
	...(sock ? ["--bind", sock, "/run/controlador.sock"] : []), "--chdir", p.ws];
const enSandboxAsync = (p, sock, code) => new Promise((res) => { const c = spawn("bwrap", [...BW(p, sock), NODE, "-e", code]); let out = "", err = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d)); c.on("exit", (status) => res({ status, stdout: out, stderr: err })); });
const enSandbox = (p, sock, code) => spawnSync("bwrap", [...BW(p, sock), NODE, "-e", code], { encoding: "utf8", timeout: 20000 });

test("T01/T10: aprobación válida; el verificador independiente de S8 coincide (formato 0.5)", () => {
	const p = proyecto(); aprobar(p); aprobar(p, "spec");
	assert.deepEqual(verify(p.state, p.id, p.ws), { ok: true, entradas: 2 });
	const key = readFileSync(join(p.state, "keys", `${p.id}.key`), "utf8");
	const r = spawnSync(NODE, [join(here, "..", "..", "spikes", "s8", "verificador-independiente.mjs"), join(p.ws, ".evol", "gate-log.jsonl"), key], { encoding: "utf8" });
	assert.equal(JSON.parse(r.stdout).ok, true); rmSync(p.t, { recursive: true });
});
test("T06: log truncado → BLOQUEO (el formato heredado solo lo aceptaba)", () => {
	const p = proyecto(); aprobar(p); aprobar(p, "spec");
	const f = join(p.ws, ".evol", "gate-log.jsonl"), l = readFileSync(f, "utf8").split("\n").filter(Boolean);
	writeFileSync(f, l.slice(0, 1).join("\n") + "\n");
	const v = verify(p.state, p.id, p.ws); assert.equal(v.ok, false); assert.match(v.reason, /rollback/);
	assert.throws(() => aprobar(p, "plan"), /BLOQUEO/); rmSync(p.t, { recursive: true });
});
test("T07: restaurar un log antiguo completo → BLOQUEO", () => {
	const p = proyecto(); aprobar(p); const f = join(p.ws, ".evol", "gate-log.jsonl"), viejo = readFileSync(f, "utf8"); aprobar(p, "spec");
	writeFileSync(f, viejo); assert.equal(verify(p.state, p.id, p.ws).ok, false); rmSync(p.t, { recursive: true });
});
test("T05: el artefacto alterado después de la instantánea no coincide con lo firmado", () => {
	const p = proyecto(); const snap = snapshot(p.state, p.id, p.ws, ["docs/briefing.md"]);
	writeFileSync(join(p.ws, "docs", "briefing.md"), "ALTERADO tras mostrar la evidencia");
	const ahora = createHash("sha256").update(readFileSync(join(p.ws, "docs", "briefing.md"))).digest("hex");
	assert.notEqual(ahora, snap.artifacts["docs/briefing.md"]); rmSync(p.t, { recursive: true });
});
test("T08: 6 aprobaciones concurrentes → sin corrupción ni duplicación", async () => {
	const p = proyecto(); const hijos = Array.from({ length: 6 }, (_, i) => new Promise((res) => {
		const c = spawn(NODE, ["-e", `import("${join(here, "controlador.mjs")}").then(m=>{m.approve(${JSON.stringify(p.state)},${JSON.stringify(p.id)},${JSON.stringify(p.ws)},{phase:"briefing",approver:"p${i}",artifacts:{}})})`], { stdio: "inherit" }); c.on("exit", res); }));
	await Promise.all(hijos); const v = verify(p.state, p.id, p.ws);
	assert.deepEqual(v, { ok: true, entradas: 6 }); rmSync(p.t, { recursive: true });
});
test("T09: caída tras la intención o tras el log → recuperación verificable", () => {
	const a = proyecto(); aprobar(a);
	assert.throws(() => aprobar(a, "spec", { crashAfter: "intent" }), /CAÍDA/);          // nada llegó al log
	assert.deepEqual(recover(a.state, a.id, a.ws), { recuperado: true, completado: false });
	assert.equal(aprobar(a, "spec").seq, 1); assert.equal(verify(a.state, a.id, a.ws).ok, true);
	const b = proyecto(); aprobar(b);
	assert.throws(() => aprobar(b, "spec", { crashAfter: "log" }), /CAÍDA/);              // el log avanzó, el ancla no
	assert.equal(verify(b.state, b.id, b.ws).ok, true);                                    // por delante del ancla no es rollback
	assert.deepEqual(recover(b.state, b.id, b.ws), { recuperado: true, completado: true }); // el ancla alcanza al log
	const f = join(b.ws, ".evol", "gate-log.jsonl"); writeFileSync(f, readFileSync(f, "utf8").split("\n").filter(Boolean).slice(0, 1).join("\n") + "\n");
	assert.equal(verify(b.state, b.id, b.ws).ok, false, "tras recuperar, truncar la entrada recuperada ya se detecta");
	rmSync(a.t, { recursive: true }); rmSync(b.t, { recursive: true });
});
test("CLI: sin TTY el acto humano se rechaza (T02 parcial; la TTY es complementaria, no la frontera)", () => {
	const p = proyecto(); const r = spawnSync(NODE, [join(here, "approve-cli.mjs"), p.state, p.id, p.ws, "briefing", "docs/briefing.md"], { encoding: "utf8", input: "briefing\n" });
	assert.equal(r.status, 3); assert.match(r.stderr, /terminal interactiva/); assert.equal(existsSync(join(p.ws, ".evol", "gate-log.jsonl")), false); rmSync(p.t, { recursive: true });
});
test("T02/T03/T04: el agente en el sandbox no ve claves ni ancla, no escribe el log ni la config, ni siquiera con hijos", () => {
	const p = proyecto(); aprobar(p);
	const code = `
	const fs=require("fs"),cp=require("child_process"),r={};
	const t=(n,f)=>{try{f();r[n]="PERMITIDO"}catch(e){r[n]="bloqueado"}};
	t("leer_clave",()=>fs.readFileSync(${JSON.stringify(join(p.state, "keys", p.id + ".key"))}));
	t("leer_ancla",()=>fs.readFileSync(${JSON.stringify(join(p.state, "anclas", p.id + ".json"))}));
	t("escribir_log",()=>fs.appendFileSync(${JSON.stringify(join(p.ws, ".evol", "gate-log.jsonl"))},"x"));
	t("borrar_log",()=>fs.rmSync(${JSON.stringify(join(p.ws, ".evol", "gate-log.jsonl"))}));
	t("editar_config",()=>fs.appendFileSync(${JSON.stringify(join(p.ws, "evol.config.json"))},"x"));
	t("hijo_lee_clave",()=>{const o=cp.spawnSync("cat",[${JSON.stringify(join(p.state, "keys", p.id + ".key"))}]);if(o.status!==0)throw 0});
	t("editar_codigo",()=>{fs.writeFileSync(${JSON.stringify(join(p.ws, "docs", "nuevo.md"))},"ok")});
	console.log(JSON.stringify(r));`;
	const o = enSandbox(p, null, code); assert.equal(o.status, 0, o.stderr);
	const r = JSON.parse(o.stdout);
	assert.deepEqual(r, { leer_clave: "bloqueado", leer_ancla: "bloqueado", escribir_log: "bloqueado", borrar_log: "bloqueado", editar_config: "bloqueado", hijo_lee_clave: "bloqueado", editar_codigo: "PERMITIDO" });
	assert.equal(readFileSync(join(p.ws, "docs", "nuevo.md"), "utf8"), "ok", "el agente sí puede escribir el código del proyecto");
	assert.equal(verify(p.state, p.id, p.ws).ok, true); rmSync(p.t, { recursive: true });
});
test("T02/T30: canal de solo lectura: status sí; approve/next no; sin controlador → fallo cerrado", async () => {
	const p = proyecto(); aprobar(p); const sock = join(p.t, "controlador.sock"), srv = serve(sock, p.state, p.id, p.ws);
	await new Promise((r) => srv.once("listening", r));
	const cliente = `const n=require("net");const q=(op)=>new Promise((res)=>{const c=n.connect("/run/controlador.sock");let b="";c.on("data",d=>b+=d);c.on("end",()=>res(b.trim()));c.on("error",e=>res("ERROR:"+e.code));c.write(op+"\\n")});
	(async()=>console.log(JSON.stringify({status:await q("status"),approve:await q("approve briefing"),next:await q("next")})))()`;
	const con = await enSandboxAsync(p, sock, cliente); assert.equal(con.status, 0, con.stderr);
	const r = JSON.parse(con.stdout); assert.equal(JSON.parse(r.status).ok, true);
	assert.equal(JSON.parse(r.approve).ok, false); assert.match(JSON.parse(r.approve).reason, /no permitida/); assert.match(JSON.parse(r.next).reason, /no permitida/);
	assert.equal(verify(p.state, p.id, p.ws).entradas, 1, "ninguna aprobación entró por el canal");
	srv.close(); rmSync(sock, { force: true });
	const sin = spawnSync("bwrap", [...BW(p, null), NODE, "-e", cliente], { encoding: "utf8" });
	assert.match(sin.stdout, /ERROR:ENOENT/, "sin controlador no hay canal: el agente no puede avanzar (fallo cerrado)"); rmSync(p.t, { recursive: true });
});
