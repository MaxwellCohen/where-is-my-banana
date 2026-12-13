import { describe, expect, it } from "vitest";
import { formatPackageMarkdown, formatPackageTable } from "../../src/wins/packages.js";
import type { PackageRow } from "../../src/wins/types.js";

const rows: PackageRow[] = [
  { package: "recharts", bytes: 8192, pct: 12.5, routes: 2, topImporter: "components/Chart.tsx" },
  { package: "tiny", bytes: 512, pct: 0.8, routes: 1, topImporter: null },
];

describe("package table formatting", () => {
  it("renders an empty table message", () => {
    expect(formatPackageTable([])[0]).toMatch(/No node_modules/);
    expect(formatPackageMarkdown([])).toContain("None.");
  });

  it("aligns columns and markdown rows", () => {
    const t = formatPackageTable(rows).join("\n");
    expect(t).toContain("recharts");
    expect(t).toContain("8.0");
    expect(t).toContain("components/Chart.tsx");
    expect(t).toContain("-");
    const md = formatPackageMarkdown(rows).join("\n");
    expect(md).toContain("| recharts | 8.0 | 12.5% | 2 |");
    expect(md).toContain("`components/Chart.tsx`");
  });
});
