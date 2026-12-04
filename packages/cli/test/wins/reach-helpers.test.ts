import { describe, expect, it } from "vitest";
import { buildRouteGraph } from "../../src/wins/reach.js";
import { chainFrom, importGroupKey, importGroupSkip, lostBytes, parentsWithout } from "../../src/wins/reach.js";
import { synGraph } from "../helpers-graph.js";

describe("reach helpers", () => {
  const g = synGraph(
    {
      page: { path: "app/page.tsx", sync: ["chart", "other"] },
      chart: { path: "components/Chart.tsx", sync: ["recharts"] },
      other: { path: "components/Other.tsx", sync: ["recharts"] },
      recharts: { path: "node_modules/recharts/index.js" },
    },
    {
      "/": {
        seeds: ["page"],
        bytes: {
          "app/page.tsx": 100,
          "components/Chart.tsx": 200,
          "components/Other.tsx": 150,
          "node_modules/recharts/index.js": 5000,
        },
      },
    },
  );
  const rg = buildRouteGraph(g, "/")!;

  it("builds a chain and measures bytes lost when cutting an edge", () => {
    const chart = rg.paths.indexOf("components/Chart.tsx");
    expect(chart).toBeGreaterThan(0);
    const page = rg.paths.indexOf("app/page.tsx");
    const parent = rg.parent;
    expect(chainFrom(rg, parent, chart).join(" -> ")).toContain("components/Chart.tsx");
    const skip = importGroupSkip(rg, page, chart);
    const without = parentsWithout(rg, skip);
    // Chart leaves; recharts stays via Other.
    expect(lostBytes(rg, without)).toBe(200);
    expect(importGroupKey(rg, page, chart)).toContain("app/page.tsx");
  });
});
