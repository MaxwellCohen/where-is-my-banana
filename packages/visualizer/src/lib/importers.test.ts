import { describe, expect, it } from "vitest";
import type { TreeNode } from "./types";
import { rankImporters } from "./importers";

const n = (
  id: string,
  path: string | undefined,
  totalBytes: number,
  children: TreeNode[] = [],
  over: Partial<TreeNode> = {},
): TreeNode => ({
  kind: "module",
  id,
  label: id,
  path,
  selfBytes: totalBytes,
  totalBytes,
  routeCount: 1,
  children,
  ...over,
});

describe("rankImporters", () => {
  it("returns empty without a tree", () => {
    expect(rankImporters(undefined)).toEqual([]);
  });

  it("ranks app files by pull weight and can include vendors", () => {
    const chart = n("Chart", "components/Chart.tsx", 8000);
    const vendor = n("recharts", "node_modules/recharts/index.js", 5000);
    const page = n("page", "app/page.tsx", 9000, [chart, vendor]);
    const appOnly = rankImporters(page, { appOnly: true });
    expect(appOnly.map((r) => r.path)).toEqual(["app/page.tsx", "components/Chart.tsx"]);
    expect(appOnly[0]!.pullBytes).toBe(9000);
    const all = rankImporters(page, { appOnly: false });
    expect(all.some((r) => r.path?.includes("node_modules/"))).toBe(true);
  });

  it("skips shared and cycle nodes", () => {
    const shared = n("shared", "lib/shared.ts", 100, [], { shared: true });
    const cycle = n("cycle", "lib/cycle.ts", 100, [], { cycle: true });
    const root = n("page", "app/page.tsx", 200, [shared, cycle]);
    expect(rankImporters(root).map((r) => r.path)).toEqual(["app/page.tsx"]);
  });
});
