import { describe, expect, it } from "vitest";
import {
  compareWinsForRoute,
  editPrompt,
  expectedSavedBytes,
  nextSafeWin,
  pathsMatch,
  normalizePath,
  parseWinsReport,
  routeExpectedBytes,
  safeSavings,
} from "./wins";

const win = (over: Record<string, unknown> = {}) => ({
  id: "w1",
  fixKind: "lazy",
  safety: "safe",
  safetyReasons: [],
  usage: "x",
  edge: { importer: "a.ts", imported: "b.ts", packageName: null },
  routes: { "/": 100 },
  totalSavedBytes: 100,
  byteSource: "measured",
  chain: ["a.ts", "b.ts"],
  edit: { summary: "s", steps: ["one"], verify: "v" },
  ...over,
});
const report = (wins: unknown[]) => ({
  version: "2",
  routes: [{ route: "/", firstLoadBytes: 100_000 }, { route: 1 }],
  wins,
});

describe("parseWinsReport", () => {
  it("keeps valid wins and drops malformed ones", () => {
    const r = parseWinsReport(
      report([
        win(),
        win({ id: "bad1", edit: { summary: "s", steps: "no", verify: "v" } }),
        win({ id: "bad2", edge: null }),
        win({ id: "bad3", chain: [1] }),
        win({ id: "bad4", fixKind: "nope" }),
        null,
      ]),
    );
    expect(r.wins.map((w) => w.id)).toEqual(["w1"]);
    expect(r.routes).toHaveLength(1);
  });
  it("tolerates missing verify / unknown safety+usage and counts drops", () => {
    const r = parseWinsReport({
      ...report([
        win({ id: "t1", safety: "weird", usage: 5, edit: { summary: "s", steps: [] } }),
        win({ id: "t2", routes: { "/": 1, "/x": "bad" } }),
        win({ id: "bad", fixKind: "nope" }),
      ]),
      version: "3",
    });
    expect(r.version).toBe("3");
    expect(r.droppedWins).toBe(1);
    expect(r.wins[0]).toMatchObject({ safety: "needs-review", usage: "unknown", edit: { verify: "" } });
    expect(r.wins[1].routes).toEqual({ "/": 1 });
  });
  it("keeps every fix kind the CLI emits", () => {
    const kinds = ["lazy", "move-to-server", "swap-package", "deep-import", "remove", "stub-alias", "guard-heavy"];
    const r = parseWinsReport(report(kinds.map((fixKind) => win({ id: fixKind, fixKind }))));
    expect(r.wins.map((w) => w.fixKind)).toEqual(kinds);
    expect(r.droppedWins).toBe(0);
  });
  it("rejects wrong envelope", () => {
    expect(() => parseWinsReport({ wins: [] })).toThrow(/WinsReport/);
    expect(() => parseWinsReport(null)).toThrow(/WinsReport/);
  });
  it("keeps optional packages table", () => {
    const r = parseWinsReport({
      ...report([]),
      packages: [
        { package: "recharts", bytes: 8000, pct: 10, routes: 1, topImporter: "a.tsx" },
        { package: "bad", bytes: -1 },
      ],
    });
    expect(r.packages).toEqual([
      { package: "recharts", bytes: 8000, pct: 10, routes: 1, topImporter: "a.tsx" },
    ]);
  });
});

describe("helpers", () => {
  it("normalizes and matches paths", () => {
    expect(normalizePath("./src\\a.ts?x#y")).toBe("src/a.ts");
    expect(pathsMatch("/app/src/a.ts", "src/a.ts")).toBe(true);
    expect(pathsMatch("", "a")).toBe(false);
  });
  it("sums safe savings and builds prompt", () => {
    const r = parseWinsReport(report([win(), win({ id: "w2", safety: "needs-review" })]));
    expect(safeSavings(r, "/")).toBe(100);
    expect(editPrompt(r.wins[0])).toContain("1. one");
  });

  it("does not stack safe wins on the same import and caps at first-load", () => {
    const r = parseWinsReport({
      version: "2",
      routes: [{ route: "/", firstLoadBytes: 500 }],
      wins: [
        win({ id: "a", edge: { importer: "a.ts", imported: "shared.ts", packageName: null }, routes: { "/": 400 }, totalSavedBytes: 400 }),
        win({ id: "b", edge: { importer: "b.ts", imported: "shared.ts", packageName: null }, routes: { "/": 300 }, totalSavedBytes: 300 }),
        win({ id: "c", edge: { importer: "c.ts", imported: "other.ts", packageName: null }, routes: { "/": 200 }, totalSavedBytes: 200 }),
      ],
    });
    // best of shared (400) + other (200) = 600, capped at first-load 500
    expect(safeSavings(r, "/")).toBe(500);
  });

  it("picks the next safe win and skips zero / failed ones", () => {
    const r = parseWinsReport(
      report([
        win({ id: "review", safety: "needs-review", routes: { "/": 900 }, totalSavedBytes: 900 }),
        win({ id: "failed", status: "failed-previously", routes: { "/": 800 }, totalSavedBytes: 800 }),
        win({ id: "preload", predictedSavedBytes: 0, movesToPreloadedBytes: 100, routes: { "/": 100 }, totalSavedBytes: 100 }),
        win({ id: "small", routes: { "/": 50 }, totalSavedBytes: 50 }),
        win({ id: "big", routes: { "/": 200 }, totalSavedBytes: 200 }),
      ]),
    );
    expect(nextSafeWin(r, "/")?.id).toBe("big");
    expect(nextSafeWin(r, "/missing")).toBeNull();
  });
});

describe("predicted savings", () => {
  it("keeps predicted fields and drops malformed ones", () => {
    const r = parseWinsReport(
      report([
        win({
          id: "ok",
          predictedSavedBytes: 80,
          confidence: "low",
          movesToPreloadedBytes: 0,
          status: "failed-previously",
          alsoReachableVia: [["app/layout.tsx", "chart.tsx"]],
        }),
        win({ id: "bad-fields", predictedSavedBytes: -5, confidence: "nope", alsoReachableVia: ["nope"], status: "nope" }),
      ]),
    );
    expect(r.wins[0]).toMatchObject({
      predictedSavedBytes: 80,
      confidence: "low",
      movesToPreloadedBytes: 0,
      status: "failed-previously",
      alsoReachableVia: [["app/layout.tsx", "chart.tsx"]],
    });
    expect(r.wins[1].predictedSavedBytes).toBeUndefined();
    expect(r.wins[1].confidence).toBeUndefined();
    expect(r.wins[1].alsoReachableVia).toBeUndefined();
    expect(r.wins[1].status).toBeUndefined();
  });

  it("charges the lazy runtime per route and ignores preload-only wins", () => {
    const r = parseWinsReport(
      report([
        win({
          id: "lazy",
          edge: { importer: "a.ts", imported: "chart.tsx", packageName: null },
          totalSavedBytes: 10000,
          predictedSavedBytes: 8500,
          routes: { "/": 10000, "/dash": 4000 },
        }),
        win({
          id: "preload",
          edge: { importer: "a.ts", imported: "always.tsx", packageName: null },
          totalSavedBytes: 22000,
          predictedSavedBytes: 0,
          movesToPreloadedBytes: 22000,
          routes: { "/": 22000 },
        }),
        win({ id: "old", edge: { importer: "a.ts", imported: "other.ts", packageName: null } }),
      ]),
    );
    const lazy = r.wins.find((w) => w.id === "lazy")!;
    const preload = r.wins.find((w) => w.id === "preload")!;
    expect(routeExpectedBytes(lazy, "/")).toBe(8500);
    expect(routeExpectedBytes(lazy, "/dash")).toBe(2500);
    expect(routeExpectedBytes(preload, "/")).toBe(0);
    expect(expectedSavedBytes(preload)).toBe(0);
    expect(safeSavings(r, "/")).toBe(8500 + 100);
    expect(compareWinsForRoute(preload, lazy, "/")).toBeGreaterThan(0);
  });
});
