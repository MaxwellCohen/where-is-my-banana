import { describe, expect, it } from "vitest";
import type { TreeNode } from "./types";
import { routeForModule, treeHasModule } from "./hotspots";

const n = (id: string, path: string | undefined, children: TreeNode[] = []): TreeNode => ({
  kind: "module",
  id,
  label: id,
  path,
  selfBytes: 1,
  totalBytes: 1,
  routeCount: 2,
  children,
});

describe("hotspot jump", () => {
  const chart = n("Chart", "components/Chart.tsx");
  const home = n("page", "app/page.tsx", [chart]);
  const about = n("about", "app/about/page.tsx");

  it("finds a module in a tree", () => {
    expect(treeHasModule(home, "components/Chart.tsx")).toBe(true);
    expect(treeHasModule(about, "components/Chart.tsx")).toBe(false);
    expect(treeHasModule(undefined, "x")).toBe(false);
  });

  it("keeps the selected route when it already has the module", () => {
    expect(
      routeForModule("components/Chart.tsx", "/", [{ route: "/", totalBytes: 1, moduleCount: 1 }, { route: "/about", totalBytes: 1, moduleCount: 1 }], {
        "/": home,
        "/about": about,
      }),
    ).toBe("/");
  });

  it("switches to a route that has the module", () => {
    expect(
      routeForModule("components/Chart.tsx", "/about", [{ route: "/", totalBytes: 1, moduleCount: 1 }, { route: "/about", totalBytes: 1, moduleCount: 1 }], {
        "/": home,
        "/about": about,
      }),
    ).toBe("/");
  });
});
