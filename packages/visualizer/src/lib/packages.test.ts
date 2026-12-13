import { describe, expect, it } from "vitest";
import {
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
    expect(rows.find((r) => r.package === "tiny")).toMatchObject({ bytes: 100, topImporter: "app/page.tsx" });
  });

  it("does not double-count modules repeated as shared or cycle leaves", () => {
    const again = (flag: "shared" | "cycle"): TreeNode => ({
      ...n("recharts", "node_modules/recharts/index.js", 5000),
      [flag]: true,
    });
    const page = n("page", "app/page.tsx", 50, [
      n("Chart", "components/Chart.tsx", 100, [n("recharts", "node_modules/recharts/index.js", 5000)]),
      n("Other", "components/Other.tsx", 100, [again("shared"), again("cycle")]),
    ]);
    const rows = packagesFromTrees([{ route: "/", totalBytes: 5250 }], { "/": page });
    expect(rows).toEqual([
      { package: "recharts", bytes: 5000, pct: 95.2, routes: 1, topImporter: "components/Chart.tsx" },
    ]);
  });

  it("reports the largest route and counts every route that has the package", () => {
    const tree = (bytes: number) =>
      n("page", "app/page.tsx", 0, [n("lodash", "node_modules/lodash/index.js", bytes)]);
    const rows = packagesFromTrees(
      [
        { route: "/a", totalBytes: 1000 },
        { route: "/b", totalBytes: 400 },
        { route: "/gone", totalBytes: 1 },
      ],
      { "/a": tree(100), "/b": tree(300) },
    );
    expect(rows).toEqual([{ package: "lodash", bytes: 300, pct: 75, routes: 2, topImporter: "app/page.tsx" }]);
  });

  it("prefers wins packages over derived ones", () => {
    const fromWins = parsePackageRows([{ package: "lodash", bytes: 1, pct: 1, routes: 1 }]);
    expect(resolvePackages(fromWins, [], {}).map((r) => r.package)).toEqual(["lodash"]);
    expect(resolvePackages(undefined, [], {})).toEqual([]);
  });
});
