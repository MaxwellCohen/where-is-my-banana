import { describe, expect, it } from "vitest";
import { compareWins, deltaForRoute } from "./compare-wins";
import { parseWinsReport } from "./wins";

const win = (id: string, routeBytes: number, route = "/") => ({
  id,
  fixKind: "lazy",
  safety: "safe",
  safetyReasons: [],
  usage: "x",
  edge: { importer: "a.ts", imported: `${id}.ts`, packageName: null },
  routes: { [route]: routeBytes },
  totalSavedBytes: routeBytes,
  byteSource: "measured",
  chain: ["a.ts", `${id}.ts`],
  edit: { summary: "s", steps: [], verify: "v" },
});

const report = (firstLoad: number, wins: unknown[], route = "/") =>
  parseWinsReport({
    version: "2",
    routes: [{ route, firstLoadBytes: firstLoad }],
    wins,
  });

describe("compareWins", () => {
  it("reports route deltas and resolved/new wins", () => {
    const before = report(10_000, [win("a", 100), win("b", 50)]);
    const after = report(8_000, [win("b", 50), win("c", 20)]);
    const c = compareWins(before, after);
    expect(c.routes[0]).toMatchObject({ route: "/", before: 10_000, after: 8_000, delta: -2_000 });
    expect(c.totalDelta).toBe(-2_000);
    expect(c.resolved.map((w) => w.id)).toEqual(["a"]);
    expect(c.introduced.map((w) => w.id)).toEqual(["c"]);
    expect(deltaForRoute(c, "/")?.delta).toBe(-2_000);
    expect(deltaForRoute(c, "/missing")).toBeUndefined();
  });

  it("skips routes that exist in only one report", () => {
    const before = parseWinsReport({
      version: "2",
      routes: [
        { route: "/", firstLoadBytes: 100 },
        { route: "/gone", firstLoadBytes: 50 },
      ],
      wins: [],
    });
    const after = parseWinsReport({
      version: "2",
      routes: [
        { route: "/", firstLoadBytes: 80 },
        { route: "/new", firstLoadBytes: 40 },
      ],
      wins: [],
    });
    const c = compareWins(before, after);
    expect(c.routes.map((r) => r.route)).toEqual(["/"]);
    expect(c.totalDelta).toBe(-20);
  });
});
