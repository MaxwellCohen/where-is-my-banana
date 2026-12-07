import { gunzipSync } from "node:zlib";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  browserLaunchCommand,
  buildPayload,
  inlineUrl,
  launchBrowser,
  pickLocalhostCapableBrowser,
  revealFolder,
  serveOnce,
} from "../src/open.js";

function project(): string {
  const root = mkdtempSync(join(tmpdir(), "wimb-open-"));
  mkdirSync(join(root, ".wimb"));
  writeFileSync(join(root, ".wimb/bundle-graph.json"), JSON.stringify({ schemaVersion: 2, routes: [], trees: {} }));
  return root;
}

function fakeChild() {
  const child = new EventEmitter() as EventEmitter & { unref: () => void };
  child.unref = vi.fn();
  return child;
}

describe("open", () => {
  it("round-trips an inline fragment", () => {
    const gz = buildPayload(project());
    const url = inlineUrl("https://x.test/", gz)!;
    const d = url.split("#d=")[1];
    expect(JSON.parse(gunzipSync(Buffer.from(d, "base64url")).toString()).graph.schemaVersion).toBe(2);
  });
  it("includes wins.prev.json when present for auto-compare", () => {
    const root = project();
    writeFileSync(join(root, ".wimb/wins.json"), JSON.stringify({ version: "2", routes: [], wins: [] }));
    writeFileSync(join(root, ".wimb/wins.prev.json"), JSON.stringify({ version: "2", routes: [{ route: "/", firstLoadBytes: 1 }], wins: [] }));
    const payload = JSON.parse(gunzipSync(buildPayload(root)).toString());
    expect(payload.winsPrev.routes[0].firstLoadBytes).toBe(1);
    expect(payload.wins.routes).toEqual([]);
  });
  it("omits winsPrev when wins.prev.json is absent, unreadable, or opted out", () => {
    const root = project();
    expect(JSON.parse(gunzipSync(buildPayload(root)).toString())).not.toHaveProperty("winsPrev");
    writeFileSync(join(root, ".wimb/wins.prev.json"), "{not json");
    const payload = JSON.parse(gunzipSync(buildPayload(root)).toString());
    expect(payload).not.toHaveProperty("winsPrev");
    expect(payload.graph.schemaVersion).toBe(2);
    writeFileSync(join(root, ".wimb/wins.prev.json"), JSON.stringify({ version: "2", routes: [], wins: [] }));
    expect(JSON.parse(gunzipSync(buildPayload(root)).toString())).toHaveProperty("winsPrev");
    expect(JSON.parse(gunzipSync(buildPayload(root, { prev: false })).toString())).not.toHaveProperty("winsPrev");
  });
  it("throws without data", () => {
    expect(() => buildPayload(mkdtempSync(join(tmpdir(), "wimb-empty-")))).toThrow(/wimb wins/);
  });
  it("throws a clear error when wins.json is not JSON", () => {
    const root = mkdtempSync(join(tmpdir(), "wimb-bad-"));
    mkdirSync(join(root, ".wimb"));
    writeFileSync(join(root, ".wimb/wins.json"), "{not-json");
    expect(() => buildPayload(root)).toThrow(/cannot parse/);
  });
  it("serves once with CORS", async () => {
    const gz = buildPayload(project());
    await serveOnce(gz, "https://x.test", async (url) => {
      const src = decodeURIComponent(new URL(url).hash.split("#src=")[1]);
      const res = await fetch(src);
      expect(res.headers.get("access-control-allow-origin")).toBe("https://x.test");
      expect(Buffer.from(await res.arrayBuffer()).equals(gz)).toBe(true);
    });
  });
});

describe("pickLocalhostCapableBrowser", () => {
  it("returns null off macOS even when a browser path exists", () => {
    expect(pickLocalhostCapableBrowser("linux", () => true)).toBeNull();
    expect(pickLocalhostCapableBrowser("win32", () => true)).toBeNull();
  });
  it("returns the first installed darwin browser", () => {
    const exists = (p: string) => p.includes("Firefox");
    expect(pickLocalhostCapableBrowser("darwin", exists)).toBe("Firefox");
  });
  it("returns null on darwin when none are installed", () => {
    expect(pickLocalhostCapableBrowser("darwin", () => false)).toBeNull();
  });
});

describe("browserLaunchCommand / launchBrowser", () => {
  it("uses open -a when avoidSafari and a capable app are set", () => {
    expect(browserLaunchCommand("https://x/#src=1", { platform: "darwin", avoidSafari: true, capableApp: "Firefox" })).toEqual({
      cmd: "open",
      args: ["-a", "Firefox", "https://x/#src=1"],
      how: "Firefox",
    });
  });
  it("falls back to the platform default when avoidSafari has no capable app", () => {
    expect(browserLaunchCommand("https://x", { platform: "darwin", avoidSafari: true, capableApp: null }).how).toBe("default");
    expect(browserLaunchCommand("https://x", { platform: "linux" })).toEqual({ cmd: "xdg-open", args: ["https://x"], how: "default" });
    expect(browserLaunchCommand("https://x&y=1", { platform: "win32" }).args).toEqual(["/c", "start", "", "https://x^&y=1"]);
  });
  it("spawns the chosen browser and reports how", () => {
    const spawned: { cmd: string; args: string[] }[] = [];
    const spawn = ((cmd: string, args: string[]) => {
      spawned.push({ cmd, args });
      return fakeChild();
    }) as unknown as typeof import("node:child_process").spawn;
    expect(
      launchBrowser("https://viz/#src=1", {
        avoidSafari: true,
        platform: "darwin",
        pathExists: (p) => p.includes("Google Chrome"),
        spawn,
      }),
    ).toBe("Google Chrome");
    expect(spawned[0]).toEqual({ cmd: "open", args: ["-a", "Google Chrome", "https://viz/#src=1"] });
  });
  it("spawns the system opener when Safari cannot be avoided", () => {
    const spawned: { cmd: string; args: string[] }[] = [];
    const spawn = ((cmd: string, args: string[]) => {
      spawned.push({ cmd, args });
      return fakeChild();
    }) as unknown as typeof import("node:child_process").spawn;
    expect(launchBrowser("https://viz", { avoidSafari: true, platform: "darwin", pathExists: () => false, spawn })).toBe("default");
    expect(spawned[0]).toEqual({ cmd: "open", args: ["https://viz"] });
    expect(launchBrowser("https://viz", { platform: "linux", spawn })).toBe("default");
    expect(spawned[1]).toEqual({ cmd: "xdg-open", args: ["https://viz"] });
  });
  it("reveals a folder with the platform file manager", () => {
    const spawned: { cmd: string; args: string[] }[] = [];
    const spawn = ((cmd: string, args: string[]) => {
      spawned.push({ cmd, args });
      return fakeChild();
    }) as unknown as typeof import("node:child_process").spawn;
    expect(revealFolder("/tmp/wimb", { platform: "darwin", pathExists: () => true, spawn })).toBe(true);
    expect(spawned[0]).toEqual({ cmd: "open", args: ["/tmp/wimb"] });
    expect(revealFolder("C:\\wimb", { platform: "win32", pathExists: () => true, spawn })).toBe(true);
    expect(spawned[1]).toEqual({ cmd: "explorer", args: ["C:\\wimb"] });
    expect(revealFolder("/tmp/wimb", { platform: "linux", pathExists: () => true, spawn })).toBe(true);
    expect(spawned[2]).toEqual({ cmd: "xdg-open", args: ["/tmp/wimb"] });
    expect(revealFolder("/missing", { pathExists: () => false, spawn })).toBe(false);
    expect(spawned).toHaveLength(3);
  });
});
