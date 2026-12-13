import { describe, expect, it } from "vitest";
import { formatBarrelsMarkdown } from "../../src/wins/barrels.js";
import type { BarrelFinding } from "../../src/wins/types.js";

describe("formatBarrelsMarkdown", () => {
  it("returns nothing when there are no barrels", () => {
    expect(formatBarrelsMarkdown([])).toEqual([]);
  });

  it("lists importers and the fix for each finding", () => {
    const finding: BarrelFinding = {
      target: "components/Chart.tsx",
      barrel: "components/index.tsx",
      kind: "proposed-lazy",
      chain: ["app/page.tsx", "components/index.tsx", "components/Chart.tsx"],
      routes: ["/"],
      importers: [{ file: "app/page.tsx", line: 3 }],
      fix: "import Chart directly",
    };
    const md = formatBarrelsMarkdown([finding]).join("\n");
    expect(md).toContain("## Barrels that defeat lazy loading");
    expect(md).toContain("proposed lazy win");
    expect(md).toContain("`app/page.tsx:3`");
    expect(md).toContain("import Chart directly");
  });
});
