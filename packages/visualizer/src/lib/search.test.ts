import { describe, expect, it } from "vitest";
import { fileMatches, includesQuery } from "./search";

describe("search", () => {
  it("matches routes case-insensitively and treats a blank query as everything", () => {
    expect(includesQuery("/Dashboard", " dash ")).toBe(true);
    expect(includesQuery("/blog", "dash")).toBe(false);
    expect(includesQuery("/blog", "  ")).toBe(true);
  });

  it("matches a file by label or path", () => {
    expect(fileMatches("Chart", "components/Chart.tsx", "chart")).toBe(true);
    expect(fileMatches("Chart", "components/Chart.tsx", "components/ch")).toBe(true);
    expect(fileMatches("Chart", "components/Chart.tsx", "moment")).toBe(false);
    expect(fileMatches("Chart", "components/Chart.tsx", "")).toBe(true);
  });
});
