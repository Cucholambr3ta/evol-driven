// Acto humano: exige TTY real en el proceso del controlador y escribir el nombre de la fase (como evol 0.5, D12).
// Uso: node approve-cli.mjs <estado> <id> <workspace> <fase> <artefacto>...
import { createInterface } from "node:readline";
import { snapshot, approve, verify } from "./controlador.mjs";
const [state, id, ws, phase, ...rels] = process.argv.slice(2);
if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error("BLOQUEO: aprobar exige una terminal interactiva."); process.exit(3); }
const v = verify(state, id, ws); if (!v.ok) { console.error(`BLOQUEO: ${v.reason}`); process.exit(4); }
const snap = snapshot(state, id, ws, rels); // se muestra y se firma la COPIA del controlador
console.log("Evidencia (copia del controlador):"); for (const [r, h] of Object.entries(snap.artifacts)) console.log(`  ${r}  sha256:${h}`);
const rl = createInterface({ input: process.stdin, output: process.stdout });
rl.question(`Escribe «${phase}» para aprobar: `, (a) => {
	rl.close();
	if (a.trim() !== phase) { console.error("No aprobado."); process.exit(1); }
	const e = approve(state, id, ws, { phase, approver: process.env.USER ?? "persona", artifacts: snap.artifacts });
	console.log(`Aprobado seq=${e.seq}`);
});
