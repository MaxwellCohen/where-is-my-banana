import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

export const DEFAULT_VISUALIZER_URL = "https://wimb-visualizer.vercel.app";
/** Above this many fragment chars, serve the payload from localhost instead of inlining it. */
export const MAX_INLINE_FRAGMENT = 200_000;

/** Browsers that can fetch 127.0.0.1 from the hosted visualizer (Safari cannot). */
export const DARWIN_LOCALHOST_BROWSERS: { app: string; path: string }[] = [
  { app: "Google Chrome", path: "/Applications/Google Chrome.app" },
  { app: "Chromium", path: "/Applications/Chromium.app" },
  { app: "Firefox", path: "/Applications/Firefox.app" },
  { app: "Microsoft Edge", path: "/Applications/Microsoft Edge.app" },
];

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options?: SpawnOptions,
) => ChildProcess;

export function buildPayload(projectRoot: string): Buffer {
  const dir = join(projectRoot, ".wimb");
  const read = (name: string): unknown => {
    const file = join(dir, name);
    if (!existsSync(file)) return undefined;
    try {
      return JSON.parse(readFileSync(file, "utf-8"));
    } catch (e) {
      throw new Error(`cannot parse ${file}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const graph = read("bundle-graph.json");
  const wins = read("wins.json");
  /** Optional baseline from `verify --init` / a prior run. Older visualizers ignore unknown keys. */
  const winsPrev = read("wins.prev.json");
  if (!graph && !wins) throw new Error(`no .wimb/bundle-graph.json or .wimb/wins.json in ${projectRoot}; run \`wimb wins\` first`);
  return gzipSync(JSON.stringify({ graph, wins, ...(winsPrev !== undefined ? { winsPrev } : {}) }), { level: 9 });
}

export function inlineUrl(base: string, gz: Buffer): string | null {
  const frag = gz.toString("base64url");
  return frag.length <= MAX_INLINE_FRAGMENT ? `${base.replace(/\/$/, "")}/#d=${frag}` : null;
}

/** First installed browser (on this platform) that can load `#src=http://127.0.0.1…` from the hosted page. */
export function pickLocalhostCapableBrowser(
  platform: NodeJS.Platform | string,
  pathExists: (path: string) => boolean,
  candidates: readonly { app: string; path: string }[] = DARWIN_LOCALHOST_BROWSERS,
): string | null {
  if (platform !== "darwin") return null;
  for (const b of candidates) {
    if (pathExists(b.path)) return b.app;
  }
  return null;
}

export function localhostCapableBrowser(
  platform: NodeJS.Platform | string = process.platform,
  pathExists: (path: string) => boolean = existsSync,
): string | null {
  return pickLocalhostCapableBrowser(platform, pathExists);
}

/** Pure: which command opens `url` (and which label to report). */
export function browserLaunchCommand(
  url: string,
  opts: {
    platform: NodeJS.Platform | string;
    avoidSafari?: boolean;
    capableApp?: string | null;
  },
): { cmd: string; args: string[]; how: string } {
  if (opts.avoidSafari && opts.capableApp) {
    return { cmd: "open", args: ["-a", opts.capableApp, url], how: opts.capableApp };
  }
  if (opts.platform === "darwin") return { cmd: "open", args: [url], how: "default" };
  if (opts.platform === "win32") {
    return { cmd: "cmd", args: ["/c", "start", "", url.replace(/&/g, "^&")], how: "default" };
  }
  return { cmd: "xdg-open", args: [url], how: "default" };
}

/**
 * Open `url` in a browser. With `avoidSafari`, prefer Chrome/Firefox/Edge on macOS so a
 * localhost `#src=` payload can load (Safari blocks that private-network fetch).
 * Returns which app was used, or "default" for the system opener.
 */
export function launchBrowser(
  url: string,
  opts: {
    avoidSafari?: boolean;
    platform?: NodeJS.Platform | string;
    pathExists?: (path: string) => boolean;
    spawn?: SpawnFn;
  } = {},
): string {
  const platform = opts.platform ?? process.platform;
  const pathExists = opts.pathExists ?? existsSync;
  const capableApp = opts.avoidSafari ? pickLocalhostCapableBrowser(platform, pathExists) : null;
  const { cmd, args, how } = browserLaunchCommand(url, {
    platform,
    avoidSafari: opts.avoidSafari,
    capableApp,
  });
  const run = opts.spawn ?? spawn;
  const child = run(cmd, args, { stdio: "ignore", detached: true });
  child.on("error", () => undefined);
  child.unref();
  return how;
}

/** Reveal a folder in the file manager (fallback when Safari cannot fetch localhost). */
export function revealFolder(
  dir: string,
  opts: {
    platform?: NodeJS.Platform | string;
    pathExists?: (path: string) => boolean;
    spawn?: SpawnFn;
  } = {},
): boolean {
  const platform = opts.platform ?? process.platform;
  const pathExists = opts.pathExists ?? existsSync;
  if (!pathExists(dir)) return false;
  const { cmd, args } = browserLaunchCommand(dir, { platform });
  // revealFolder on win32 should use explorer for directories; keep dedicated mapping.
  const win = platform === "win32" ? { cmd: "explorer", args: [dir] } : { cmd, args };
  const run = opts.spawn ?? spawn;
  const child = run(win.cmd, win.args, { stdio: "ignore", detached: true });
  child.on("error", () => undefined);
  child.unref();
  return true;
}

/** Serve the payload once on 127.0.0.1 (CORS-open for the visualizer origin) and resolve when fetched or timed out. */
export function serveOnce(
  gz: Buffer,
  base: string,
  onReady: (url: string) => void,
  timeoutMs = 120_000,
): Promise<void> {
  const origin = new URL(base).origin;
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Private-Network", "true");
      res.setHeader("Access-Control-Allow-Methods", "GET");
      if (req.method === "OPTIONS") {
        res.writeHead(204).end();
        return;
      }
      res.writeHead(200, { "Content-Type": "application/gzip", "Content-Length": gz.length });
      res.end(gz, () => {
        clearTimeout(timer);
        server.close(() => resolve());
      });
    });
    const timer = setTimeout(() => server.close(() => resolve()), timeoutMs);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      const src = encodeURIComponent(`http://127.0.0.1:${port}/payload.json.gz`);
      onReady(`${base.replace(/\/$/, "")}/#src=${src}`);
    });
  });
}
