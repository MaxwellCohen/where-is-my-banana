import type { Win, WinsReport } from "./wins";

export interface RouteDelta {
  route: string;
  before: number;
  after: number;
  delta: number;
}

export interface WinsComparison {
  routes: RouteDelta[];
  resolved: Win[];
  introduced: Win[];
  /** Sum of per-route first-load deltas (negative = smaller bundles). */
  totalDelta: number;
}

/** Same contract as the CLI `compareWins`: routes present in both reports, wins by id. */
export function compareWins(before: WinsReport, after: WinsReport): WinsComparison {
  const b = new Map(before.routes.map((r) => [r.route, r.firstLoadBytes]));
  const a = new Map(after.routes.map((r) => [r.route, r.firstLoadBytes]));
  const routes: RouteDelta[] = [];
  for (const route of [...new Set([...b.keys(), ...a.keys()])].sort()) {
    if (!b.has(route) || !a.has(route)) continue;
    const beforeBytes = b.get(route)!;
    const afterBytes = a.get(route)!;
    routes.push({ route, before: beforeBytes, after: afterBytes, delta: afterBytes - beforeBytes });
  }
  const beforeIds = new Set(before.wins.map((w) => w.id));
  const afterIds = new Set(after.wins.map((w) => w.id));
  const resolved = before.wins.filter((w) => !afterIds.has(w.id));
  const introduced = after.wins.filter((w) => !beforeIds.has(w.id));
  const totalDelta = routes.reduce((s, r) => s + r.delta, 0);
  return { routes, resolved, introduced, totalDelta };
}

export function deltaForRoute(cmp: WinsComparison | null, route: string): RouteDelta | undefined {
  return cmp?.routes.find((r) => r.route === route);
}

/** Routes whose first-load changed, biggest absolute mover first (wins and regressions). */
export function routesByImpact(cmp: WinsComparison, limit = 8): RouteDelta[] {
  return cmp.routes
    .filter((r) => r.delta !== 0)
    .sort(
      (a, b) =>
        Math.abs(b.delta) - Math.abs(a.delta) ||
        a.delta - b.delta ||
        a.route.localeCompare(b.route),
    )
    .slice(0, Math.max(0, limit));
}

/** Sort key for the route sidebar when comparing: improved (negative) first, then regressions. */
export function compareRouteDelta(a: number | undefined, b: number | undefined): number {
  const da = a ?? 0;
  const db = b ?? 0;
  return da - db;
}
