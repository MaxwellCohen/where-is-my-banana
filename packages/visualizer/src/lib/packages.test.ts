import { describe, expect, it } from "vitest";
import {
  countPackagesInTree,
  packagesFromTrees,
  parsePackageRows,
  resolvePackages,
} from "./packages";
import type { TreeNode } from "./types";

const n = (
  label: string,
  path: string | undefined,
  selfBytes: number,
  children: TreeNode[] = [],
): TreeNode => ({
  kind: "module",
  id: path ?? label,
  label,
  path,
  selfBytes,
  totalBytes: selfBytes + children.reduce((s, c) => s + c.totalBytes, 0),
  routeCount: 1,
  children,
});

describe("parsePackageRows", () => {
  it("keeps valid rows and drops junk", () => {
    const rows = parsePackageRows([
      { package: "recharts", bytes: 8000, pct: 12.5, routes: 2, topImporter: "components/Chart.tsx" },
      { package: "", bytes: 1 },
      { package: "tiny", bytes: -1 },
      { package: "ok", bytes: 10 },
      null,
    ]);
    expect(rows.map((r) => r.package)).toEqual(["recharts", "ok"]);
    expect(rows[0].topImporter).toBe("components/Chart.tsx");
  });
});

describe("packagesFromTrees", () => {
  it("aggregates vendor selfBytes and finds a first-party importer", () => {
    const chart = n("Chart", "components/Chart.tsx", 100, [
      n("recharts", "node_modules/recharts/index.js", 5000, [
        n("dep", "node_modules/recharts/dep.js", 2000),
      ]),
    ]);
    const page = n("page", "app/page.tsx", 50, [chart, n("tiny", "node_modules/tiny/index.js", 100)]);
    const root: TreeNode = {
      kind: "route",
      id: "/",
      label: "/",
      selfBytes: 0,
      totalBytes: page.totalBytes,
      routeCount: 1,
      children: [page],
    };
    const rows = packagesFromTrees([{ route: "/", totalBytes: root.totalBytes }], { "/": root });
    expect(rows[0]).toMatchObject({
      package: "recharts",
      bytes: 7000,
      routes: 1,
      topImporter: "components/Chart.tsx",
    });
    expect(rows.some((r) => r.package === "tiny")).toBe(true);
    expect(countPackagesInTree(root)).toBe(2);
  });

  it("prefers wins packages over derived ones", () => {
    const fromWins = parsePackageRows([{ package: "lodash", bytes: 1, pct: 1, routes: 1 }]);
    expect(resolvePackages(fromWins, [], {}).map((r) => r.package)).toEqual(["lodash"]);
    expect(resolvePackages(undefined, [], {})).toEqual([]);
  });
});
