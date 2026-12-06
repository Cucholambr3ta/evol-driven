import { existsSync } from "node:fs";
import { leerDocumento } from "../docs/read.ts";
import { t } from "../i18n.ts";
import { evolPath } from "../paths.ts";
import type { SecFinding } from "./model.ts";

export const IGNORE_FILE = "security-ignore.json";

export interface IgnoreEntry {
  herramienta: string;
  regla: string;
  archivo: string;
  /** Optional: when present it must match too; when absent the whole file is covered for that rule. */
  linea?: number;
  motivo: string;
  responsable: string;
  /** YYYY-MM-DD, the last day the ignore still applies. */
  caduca: string;
}

export interface IgnoreReview {
  /** Entries that apply today. */
  vigentes: IgnoreEntry[];
  /** Problems worth telling the person: rejected entries, expired ones, an unreadable file. */
  problemas: string[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Today as YYYY-MM-DD in UTC, the same way `caduca` is compared. */
export const dayOf = (now: Date): string => now.toISOString().slice(0, 10);

/**
 * Reads `.evol/security-ignore.json`. A finding is ignored only here, and only with a reason, an
 * owner and an expiry date: an entry missing any of them is rejected (the finding stays), and an
 * expired one stops applying, so the finding comes back.
 */
export function reviewIgnores(root: string, now: Date): IgnoreReview {
  const file = evolPath(root, IGNORE_FILE);
  if (!existsSync(file)) return { vigentes: [], problemas: [] };
  const problemas: string[] = [];
  const name = `.evol/${IGNORE_FILE}`;
  // read the way every document is: not through a link, regular file only, at most 1 MiB
  const read = leerDocumento(file);
  if (read.ok === false) return { vigentes: [], problemas: [t("security.ignore.unreadable", { file: name, reason: read.motivo })] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(read.texto);
  } catch {
    return { vigentes: [], problemas: [t("security.ignore.invalid_json", { file: name })] };
  }
  const list = (parsed as { ignorados?: unknown } | null)?.ignorados;
  if (!Array.isArray(list)) {
    return { vigentes: [], problemas: [t("security.ignore.no_list", { file: name })] };
  }
  const today = dayOf(now);
  const vigentes: IgnoreEntry[] = [];
  list.forEach((raw: unknown, i) => {
    const e = (raw ?? {}) as Record<string, unknown>;
    const n = i + 1;
    const missing = ["herramienta", "regla", "archivo", "motivo", "responsable", "caduca"].filter(
      (k) => text(e[k]) === "",
    );
    if (missing.length > 0) {
      problemas.push(t("security.ignore.rejected_missing", { n, fields: missing.join(", ") }));
      return;
    }
    const caduca = text(e["caduca"]);
    if (!DATE.test(caduca) || Number.isNaN(Date.parse(`${caduca}T00:00:00Z`))) {
      problemas.push(t("security.ignore.rejected_date", { n }));
      return;
    }
    if (caduca < today) {
      problemas.push(t("security.ignore.expired", { n, date: caduca, tool: text(e["herramienta"]), rule: text(e["regla"]), file: text(e["archivo"]) }));
      return;
    }
    const linea = typeof e["linea"] === "number" ? e["linea"] : undefined;
    vigentes.push({
      herramienta: text(e["herramienta"]),
      regla: text(e["regla"]),
      archivo: text(e["archivo"]),
      ...(linea !== undefined ? { linea } : {}),
      motivo: text(e["motivo"]),
      responsable: text(e["responsable"]),
      caduca,
    });
  });
  return { vigentes, problemas };
}

export function isIgnored(f: SecFinding, entries: IgnoreEntry[]): IgnoreEntry | undefined {
  return entries.find(
    (e) =>
      e.herramienta === f.herramienta &&
      e.regla === f.regla &&
      e.archivo === f.archivo &&
      (e.linea === undefined || e.linea === f.linea),
  );
}
