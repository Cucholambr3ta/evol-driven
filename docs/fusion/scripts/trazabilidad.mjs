// Genera trazabilidad.md (decisión → requisito → etapa → prueba → evidencia) y comprueba que no haya huérfanos.
import { writeFileSync } from "node:fs";
const R = { // requisito: [etapas, evidencia principal (plan §22)]
	R1:["E1","Marca, paquete y bin"],R2:["E1","Marca, paquete y bin"],R3:["E2","Red, setup y revisión"],R4:["E2","Red, setup y revisión"],R5:["E4","Mapa de pruebas y Gherkin"],
	R6:["E0-S,E4a,E7","Integridad y autorización"],R7:["E5","Journal y Engram"],R8:["E6","Flujo y continuidad"],R9:["E8","Generación y techos"],R10:["E9","Auditoría e integridad"],
	R11:["E3,E9","Paridad lingüística"],R12:["E7,E10","CLI, setup y doctor"],R13:["E4,E10","Fixtures 0.5"],R14:["E6","Presupuesto de prompt"],R15:["Todas,E11","CI multiplataforma"],
	R16:["E1,E9,E11","Documentación y licencias"],R17:["E0-S,E4a,E7","Frontera, recuperación y gate"],R18:["E0-S,E4a,E7","Frontera, recuperación y gate"],R19:["E5,E10","Memoria y privacidad"],
	R20:["E5,E10","Memoria y privacidad"],R21:["E1,E2,E9,E11","SBOM e integridad"],R22:["E4,E5,E10,E11","Pruebas de restauración"],R23:["E6,E7,E8,E9","Evals y restricciones"],
	R24:["Todas","Matriz completa"],R25:["E6,E8,E11","Presupuestos"],R26:["E11","Tarball"],R27:["Todas","Registro de seguridad"],R28:["E1,E11","Bloqueo de publicación y auditoría"],
};
const D = { // decisión: requisitos que la cumplen
	D0:["R7"],D1:["R5"],D2:["R6","R12"],D3:["R8"],D4:["R7"],D5:["R11"],D6:["R1","R2"],D7:["R1","R21"],D8:["R21"],D9:["R8"],D10:["R8"],D11:["R7","R19"],D12:["R6","R12"],
	D13:["R9"],D14:["R10"],D15:["R8","R13"],D16:["R12"],D17:["R2","R28"],D18:["R3","R4"],D19:["R1","R16"],D20:["R13"],D21:["R1","R28"],
	D22:["R6","R17"],D23:["R17","R18"],D24:["R18"],D25:["R18","R22"],D26:["R19"],D27:["R10"],D28:["R21"],D29:["R20"],D30:["R24"],D31:["R24","R26"],D32:["R22"],D33:["R24","R27"],
	D34:["R17"],D35:["R23"],D36:["R28"],D37:["R4","R2"],D38:["R17","R15"],D39:["R15","R17"],D40:["R17"],D41:["R17","R20"],D42:["R6"],D43:["R9","R6"],D44:["R26","R21"],
	D45:["R24"],D46:["R14","R11"],D47:["R24"],D48:["R27"],D49:["R20"],D50:["R14"],D51:["R19","R12"],
};
const T = { // caso crítico: [requisitos, etapa donde se implementa, evidencia/spike previo]
	T01:["R6","E4a,E7","—"],T02:["R6,R17","E0-S,E7","S6 (sonda bwrap)"],T03:["R17","E0-S","S6 (sonda bwrap: clave invisible)"],T04:["R17,R18","E0-S,E4a","S6 (gate-log inalterable)"],
	T05:["R18","E4a","—"],T06:["R6,R18","E4a","S8 (truncamiento no detectado hoy)"],T07:["R18","E4a","S7 (anclaje)"],T08:["R18","E4a","—"],T09:["R22","E4a","S7"],T10:["R13,R6","E4a,E10","S8 (fixture v0.5.0)"],
	T11:["R10","E9","—"],T12:["R10","E9","—"],T13:["R23","E6-E9","—"],T14:["R9","E8","—"],T15:["R19","E5","S1 (servidor caído → isError)"],T16:["R19","E5","S1 (acuse real)"],T17:["R19","E5","S9 (colisión y D51)"],
	T18:["R20","E5,E10","—"],T19:["R21","E2,E11","S10"],T20:["R4","E2","—"],T21:["R12","E10","—"],T22:["R12","E10","—"],T23:["R22","E10","—"],T24:["R8","E6,E11","—"],T25:["R11","E3","S3"],
	T26:["R26","E11","—"],T27:["R25","E8,E11","—"],T28:["R28","E1,E11","publish.yml presente (riesgo RN8)"],T29:["R6","E4a","D42 (override humano firmado)"],T30:["R17","E0-S,E7","S6"],
};
const huerfanosD = Object.entries(D).filter(([, rs]) => rs.some((r) => !R[r])).map(([d]) => d);
const reqsCubiertos = new Set(Object.values(D).flat()), sinDecision = Object.keys(R).filter((r) => !reqsCubiertos.has(r));
const reqsEnT = new Set(Object.values(T).flatMap(([rs]) => rs.split(","))), sinPrueba = Object.keys(R).filter((r) => !reqsEnT.has(r));
let md = "# Matriz de trazabilidad inicial (E0)\n\nGenerada por `scripts/trazabilidad.mjs`. Decisión → requisito → etapa → prueba crítica → evidencia.\nLa evidencia de ejecución (resultado de las pruebas) **no existe todavía**: se completa etapa a etapa.\n\n## Requisitos\n| Req | Etapas | Decisiones | Pruebas críticas | Evidencia principal (plan §22) |\n|---|---|---|---|---|\n";
for (const [r, [et, ev]] of Object.entries(R)) md += `| ${r} | ${et} | ${Object.entries(D).filter(([, rs]) => rs.includes(r)).map(([d]) => d).join(", ") || "—"} | ${Object.entries(T).filter(([, [rs]]) => rs.split(",").includes(r)).map(([t]) => t).join(", ") || "—"} | ${ev} |\n`;
md += "\n## Casos críticos\n| Caso | Requisitos | Etapa de implementación | Evidencia previa en E0 |\n|---|---|---|---|\n";
for (const [t, [rs, et, ev]] of Object.entries(T)) md += `| ${t} | ${rs} | ${et} | ${ev} |\n`;
md += `\n## Comprobación\n- Decisiones con requisito inexistente: ${huerfanosD.join(", ") || "ninguna"}\n- Requisitos sin decisión asociada: ${sinDecision.join(", ") || "ninguno"}\n- Requisitos sin caso crítico: ${sinPrueba.join(", ") || "ninguno"} (esos requisitos se cubren con pruebas de etapa, no con casos críticos T01–T30; hay que definirlas en cada etapa)\n`;
writeFileSync(new URL("../trazabilidad.md", import.meta.url), md);
console.log({ decisiones: Object.keys(D).length, requisitos: Object.keys(R).length, casos: Object.keys(T).length, huerfanosD, sinDecision, sinPrueba });
