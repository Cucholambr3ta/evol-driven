import { describe, expect, it, makeContext, tempDir, write } from "./evol-e4c-support.ts";
import { comprobarDocs } from "../lib/evol/docs/check.ts";
import { generateDiagrams } from "../lib/evol/diagrams/index.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { scan, blockers } from "../lib/evol/security/scan.ts";
import { missingMessage } from "../lib/evol/tools.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

// The text of everything E4c ported comes from the catalogs: in English locale none of it is Spanish or a bare key.
const KEY = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;

describe("E4c en inglés", () => {
  setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

  it("los hallazgos de la documentación salen en inglés y ninguno es una clave sin traducir", () => {
    const root = tempDir();
    write(root, "docs/proyecto/INDEX.md", "# I\n\n- [roto](db/x.md)\n");
    const { hallazgos } = comprobarDocs(root);
    expect(hallazgos.length).toBeGreaterThan(0);
    for (const h of hallazgos) {
      expect(h.mensaje).not.toMatch(KEY);
      expect(h.mensaje).not.toMatch(/[áéíóúñ¿¡]/);
    }
  });

  it("un diagrama que no aplica explica el motivo en inglés", () => {
    const d = generateDiagrams(makeContext(["SDD"]), { only: [1] })[0];
    expect(d?.estado).toBe("no-aplica");
    expect(d?.motivo).not.toMatch(KEY);
    expect(d?.motivo).toMatch(/code index|not available/i);
  });

  it("el escaneo y los avisos de herramientas faltantes salen en inglés", () => {
    const saved = process.env["EVOL_DRIVEN_TOOL_GITLEAKS"];
    process.env["EVOL_DRIVEN_TOOL_GITLEAKS"] = "";
    try {
      const root = tempDir();
      write(root, "src/x.ts", "export {};\n");
      const reasons = blockers(scan(root));
      expect(reasons.length).toBeGreaterThan(0);
      expect(reasons.join(" ")).toMatch(/gitleaks/);
      for (const r of reasons) {
        expect(r).not.toMatch(KEY);
        expect(r).not.toMatch(/falta/);
      }
    } finally {
      if (saved === undefined) delete process.env["EVOL_DRIVEN_TOOL_GITLEAKS"];
      else process.env["EVOL_DRIVEN_TOOL_GITLEAKS"] = saved;
    }
    expect(missingMessage("gitleaks")).not.toMatch(KEY);
  });
});
