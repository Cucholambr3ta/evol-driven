import { t } from "../i18n.ts";
import { runBounded } from "../process.ts";
import { ToolUnavailableError, toolPath } from "../tools.ts";

export interface RasterResult {
  bytes: number;
  warnings: string[];
}

/** Rasterizes an SVG with VectorCraft's headless CLI. `scale` is pixels per SVG unit. */
export function rasterize(svgPath: string, pngPath: string, scale = 2): RasterResult {
  const bin = toolPath("vectorcraft-cli");
  if (!bin) throw new ToolUnavailableError("VectorCraft (vectorcraft-cli)", t("diagrams.vectorcraft_missing"));
  const run = runBounded(bin, ["convert", svgPath, pngPath, "--scale", String(scale)], { timeoutMs: 120_000, maxOutputBytes: 8 * 1024 * 1024 });
  if (run.error || run.status !== 0) {
    throw new ToolUnavailableError(
      "VectorCraft (vectorcraft-cli)",
      t("diagrams.vectorcraft_failed", { file: svgPath, detail: run.error ?? ((run.stderr || run.stdout).trim().split("\n")[0] || t("diagrams.no_detail")) }),
    );
  }
  try {
    const body = JSON.parse(run.stdout.trim().split("\n").pop() ?? "{}") as {
      bytes?: number;
      warnings?: string[];
    };
    return { bytes: body.bytes ?? 0, warnings: body.warnings ?? [] };
  } catch {
    return { bytes: 0, warnings: [] };
  }
}
