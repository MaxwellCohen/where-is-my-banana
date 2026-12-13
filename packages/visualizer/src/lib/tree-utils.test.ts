import { describe, expect, it } from "vitest";
import type { TreeNode } from "./types";
import { collectQueryHits } from "./tree-utils";

const n = (id: string, children: TreeNode[] = [], path?: string): TreeNode => ({
  kind: "module",
  id,
  label: id,
  path,
  selfBytes: 1,
  totalBytes: 1,
  routeCount: 1,
  children,
});

describe("collectQueryHits", () => {
  const leaf = n("Chart", [], "components/Chart.tsx");
  const root = n("page", [n("layout", [leaf]), n("other")]);

  it("returns nothing for a blank query", () => {
    expect(collectQueryHits(root, "  ").matches).toBe(0);
  });

  it("counts matches and includes the ancestors that contain them", () => {
    const hit = collectQueryHits(root, "chart");
    expect(hit.matches).toBe(1);
    expect(hit.nodes.has(leaf)).toBe(true);
    expect(hit.nodes.has(root)).toBe(true);
    expect([...hit.nodes].some((node) => node.id === "other")).toBe(false);
  });
});
