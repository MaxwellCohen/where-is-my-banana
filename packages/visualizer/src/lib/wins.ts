import { parsePackageRows, type PackageRow } from "./packages";

export type FixKind = "lazy" | "move-to-server" | "swap-package" | "deep-import" | "remove" | "stub-alias" | "guard-heavy";
export type Safety = "safe" | "needs-review";
export type Confidence = "high" | "medium" | "low";

export interface WinEdit {
  summary: string;
  replacementImport?: string;
  originalImport?: string;
  steps: string[];
  verify: string;
}

export interface Win {
  id: string;
  fixKind: FixKind;
  safety: Safety;
  safetyReasons: string[];
  usage: string;
  edge: { importer: string; imported: string; packageName: string | null };
  loc?: { line: number; column: number };
  routes: Record<string, number>;
  totalSavedBytes: number;
  byteSource: "measured" | "estimated";
  chain: string[];
  edit: WinEdit;
  /** totalSavedBytes minus the cost of the fix. Absent on reports from older CLI versions. */
  predictedSavedBytes?: number;
  confidence?: Confidence;
  /** Set when a lazy win only moves bytes from first-load into a preload. */
  movesToPreloadedBytes?: number;
  alsoReachableVia?: string[][];
  status?: "failed-previously";
}

export interface WinsReport {
  /** Version string from the input report (e.g. "2"); "unknown" if absent. */
  version: string;
  /** Number of wins in the input that were too malformed to load. */
  droppedWins: number;
  timestamp: string;
  projectRoot: string;
  byteSource: "measured" | "estimated";
  routes: { route: string; firstLoadBytes: number }[];
  wins: Win[];
  /** Top node_modules packages from the CLI (optional; older reports omit this). */
  packages?: PackageRow[];
}

const FIX_KINDS: FixKind[] = ["lazy", "move-to-server", "swap-package", "deep-import", "remove", "stub-alias", "guard-heavy"];
const isObj = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

function parseWin(v: unknown): Win | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  if (!FIX_KINDS.includes(v.fixKind as FixKind)) return null;
  if (!isStrArr(v.chain)) return null;
  if (!isNum(v.totalSavedBytes)) return null;
  const edge = v.edge;
  if (!isObj(edge) || typeof edge.importer !== "string" || typeof edge.imported !== "string") return null;
  if (edge.packageName !== null && typeof edge.packageName !== "string") return null;
  if (!isObj(v.routes)) return null;
  const routes: Record<string, number> = {};
  for (const [k, n] of Object.entries(v.routes)) if (isNum(n)) routes[k] = n;
  const edit = v.edit;
  if (!isObj(edit) || typeof edit.summary !== "string" || !isStrArr(edit.steps)) return null;
  const safety: Safety = v.safety === "safe" ? "safe" : "needs-review";
  const safetyReasons = isStrArr(v.safetyReasons) ? v.safetyReasons : [];
  const usage = typeof v.usage === "string" ? v.usage : "unknown";
  const cleanEdit: WinEdit = {
    summary: edit.summary,
    steps: edit.steps,
    verify: typeof edit.verify === "string" ? edit.verify : "",
    replacementImport: typeof edit.replacementImport === "string" ? edit.replacementImport : undefined,
    originalImport: typeof edit.originalImport === "string" ? edit.originalImport : undefined,
  };
  const loc = isObj(v.loc) && isNum(v.loc.line) && isNum(v.loc.column) ? (v.loc as Win["loc"]) : undefined;
  const nonNeg = (n: unknown): number | undefined => (isNum(n) && n >= 0 ? n : undefined);
  const confidence: Confidence | undefined =
    v.confidence === "high" || v.confidence === "medium" || v.confidence === "low" ? v.confidence : undefined;
  const alsoReachableVia =
    Array.isArray(v.alsoReachableVia) && v.alsoReachableVia.every(isStrArr) ? v.alsoReachableVia : undefined;
  return {
    ...(v as unknown as Win),
    safety,
    safetyReasons,
    usage,
    routes,
    edit: cleanEdit,
    loc,
    byteSource: v.byteSource === "measured" ? "measured" : "estimated",
    predictedSavedBytes: nonNeg(v.predictedSavedBytes),
    movesToPreloadedBytes: nonNeg(v.movesToPreloadedBytes),
    confidence,
    status: v.status === "failed-previously" ? "failed-previously" : undefined,
    alsoReachableVia,
  };
}

/** Bytes the CLI expects this win to remove. Older reports only have the measured total. */
export function expectedSavedBytes(w: Pick<Win, "predictedSavedBytes" | "totalSavedBytes">): number {
  return w.predictedSavedBytes ?? w.totalSavedBytes;
}

/**
 * What this route's first-load drops if the win lands.
 * `totalSavedBytes` is the largest single-route measurement; `predictedSavedBytes` subtracts
 * the lazy-loading runtime from that (or is 0 when the bytes only move into a preload).
 * The same runtime cost is taken off this route. A predicted 0 contributes nothing.
 */
export function routeExpectedBytes(w: Win, route: string): number {
  const measured = w.routes[route] ?? 0;
  if (measured <= 0) return 0;
  if (w.predictedSavedBytes === undefined) return measured;
  if (w.predictedSavedBytes <= 0) return 0;
  const discount = Math.max(0, w.totalSavedBytes - w.predictedSavedBytes);
  return Math.max(0, measured - discount);
}

/** Same order as the CLI, scoped to what this route would actually drop. */
export function compareWinsForRoute(a: Win, b: Win, route: string): number {
  return (
    routeExpectedBytes(b, route) - routeExpectedBytes(a, route) ||
    expectedSavedBytes(b) - expectedSavedBytes(a) ||
    (a.safety === b.safety ? 0 : a.safety === "safe" ? -1 : 1) ||
    a.id.localeCompare(b.id)
  );
}

/** Validate a parsed wins.json; tolerates missing optional fields, drops unrecoverable wins (counted in droppedWins), throws if the envelope is wrong. */
export function parseWinsReport(parsed: unknown): WinsReport {
  if (!isObj(parsed) || !Array.isArray(parsed.wins) || !Array.isArray(parsed.routes)) {
    throw new Error("JSON must be a wimb WinsReport (wins.json)");
  }
  const routes = parsed.routes.filter(
    (r): r is { route: string; firstLoadBytes: number } =>
      isObj(r) && typeof r.route === "string" && isNum(r.firstLoadBytes),
  );
  const wins = parsed.wins.map(parseWin).filter((w): w is Win => w !== null);
  const packages = parsePackageRows(parsed.packages);
  return {
    version: typeof parsed.version === "string" ? parsed.version : "unknown",
    droppedWins: parsed.wins.length - wins.length,
    timestamp: typeof parsed.timestamp === "string" ? parsed.timestamp : "",
    projectRoot: typeof parsed.projectRoot === "string" ? parsed.projectRoot : "",
    byteSource: parsed.byteSource === "measured" ? "measured" : "estimated",
    routes,
    wins,
    ...(packages.length > 0 ? { packages } : {}),
  };
}

export async function loadWinsFromFile(file: File): Promise<WinsReport> {
  if (file.size > 50 * 1024 * 1024) throw new Error("wins.json is too large (limit 50 MB)");
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error("File is not valid JSON");
  }
  return parseWinsReport(parsed);
}

export function normalizePath(p: string): string {
  return p
    .replace(/\\/g, "/")
    .replace(/[?#].*$/, "")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "");
}

export function pathsMatch(a: string, b: string): boolean {
  const x = normalizePath(a);
  const y = normalizePath(b);
  if (!x || !y) return false;
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`);
}

export function winsForRoute(report: WinsReport | null, route: string): Win[] {
  return report ? report.wins.filter((w) => route in w.routes) : [];
}

/**
 * Highest-value safe win for this route that still predicts a first-load drop.
 * Skips failed-previously and zero-savings (preload-only) wins.
 */
export function nextSafeWin(report: WinsReport | null, route: string): Win | null {
  const candidates = winsForRoute(report, route).filter(
    (w) => w.safety === "safe" && w.status !== "failed-previously" && routeExpectedBytes(w, route) > 0,
  );
  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) => compareWinsForRoute(a, b, route))[0] ?? null;
}

/**
 * Predicted first-load drop from safe wins on this route.
 * Cuts into the same imported module cannot stack (keep the best), and the
 * total cannot exceed the route's first-load bytes.
 */
export function safeSavings(report: WinsReport | null, route: string): number {
  const safe = winsForRoute(report, route).filter((w) => w.safety === "safe");
  const bestByImport = new Map<string, number>();
  for (const w of safe) {
    const key = normalizePath(w.edge.imported) || w.edge.imported;
    const n = routeExpectedBytes(w, route);
    bestByImport.set(key, Math.max(bestByImport.get(key) ?? 0, n));
  }
  let sum = 0;
  for (const n of bestByImport.values()) sum += n;
  const cap = firstLoadBytes(report, route);
  return cap === undefined ? sum : Math.min(sum, cap);
}

export function firstLoadBytes(report: WinsReport | null, route: string): number | undefined {
  return report?.routes.find((r) => r.route === route)?.firstLoadBytes;
}

export function editPrompt(w: Win): string {
  const lines = [w.edit.summary];
  lines.push(`File: ${w.edge.importer}${w.loc ? `:${w.loc.line}` : ""}`);
  if (w.edit.originalImport) lines.push(`Replace: ${w.edit.originalImport}`);
  if (w.edit.replacementImport) lines.push(`With: ${w.edit.replacementImport}`);
  w.edit.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  lines.push(`Verify: ${w.edit.verify}`);
  return lines.join("\n");
}
