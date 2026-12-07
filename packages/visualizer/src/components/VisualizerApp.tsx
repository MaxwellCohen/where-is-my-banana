"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { rankImporters } from "@/lib/importers";
import { loadGraphFromFile } from "@/lib/load-graph";
import { loadLaunchPayloadFromHash } from "@/lib/url-payload";
import type { BundleSide, VizGraph, VizSide } from "@/lib/types";
import { formatBytes } from "@/lib/format";
import { TreeNodeRow, collectHitAncestors } from "./TreeNodeRow";
import { ImporterTable } from "./ImporterTable";
import { CopyPromptButton } from "./CopyPromptButton";
import { ComparePanel } from "./ComparePanel";
import { NextWinCard } from "./NextWinCard";
import { PackagesPanel } from "./PackagesPanel";
import { WinsPanel } from "./WinsPanel";
import { TreemapView } from "./charts/TreemapView";
import { IcicleView } from "./charts/IcicleView";
import { SunburstView } from "./charts/SunburstView";
import { RouteGraph } from "./charts/RouteGraph";
import { RoutesChart } from "./charts/RoutesChart";
import { findNode } from "@/lib/viz-layout";
import { compareRouteDelta, compareWins, deltaForRoute } from "@/lib/compare-wins";
import { routeForModule } from "@/lib/hotspots";
import { resolvePackages, type PackageRow } from "@/lib/packages";
import { fileMatches, includesQuery } from "@/lib/search";
import { collectQueryHits, walkTree } from "@/lib/tree-utils";
import {
  compareWinsForRoute,
  firstLoadBytes,
  loadWinsFromFile,
  nextSafeWin,
  safeSavings,
  winsForRoute,
  type Win,
  type WinsReport,
} from "@/lib/wins";

type ViewMode = "importers" | "tree" | "treemap" | "icicle" | "sunburst" | "ornaments" | "routes";
type RouteSort = "size" | "delta";

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: "importers", label: "Sorted files" },
  { id: "tree", label: "Tree" },
  { id: "treemap", label: "Treemap" },
  { id: "icicle", label: "Icicle" },
  { id: "sunburst", label: "Sunburst" },
  { id: "ornaments", label: "Graph" },
  { id: "routes", label: "Routes" },
];

function sideBundle(graph: VizGraph, side: BundleSide): VizSide {
  if (graph.sides?.[side]) return graph.sides[side];
  // v1 payloads are client-only
  if (side === "server") return { routes: [], trees: {} };
  return { routes: graph.routes, trees: graph.trees };
}

export function VisualizerApp() {
  const [graph, setGraph] = useState<VizGraph | null>(null);
  const [side, setSide] = useState<BundleSide>("client");
  const [view, setView] = useState<ViewMode>("importers");
  const [appOnly, setAppOnly] = useState(true);
  const [selected, setSelected] = useState("/");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wins, setWins] = useState<WinsReport | null>(null);
  const [prevWins, setPrevWins] = useState<WinsReport | null>(null);
  const [fromLink, setFromLink] = useState(false);
  const [winId, setWinId] = useState<string | null>(null);
  const [onlyWins, setOnlyWins] = useState(false);
  const [safeWinsOnly, setSafeWinsOnly] = useState(false);
  const [zoomId, setZoomId] = useState<string | null>(null);
  const [routeQuery, setRouteQuery] = useState("");
  const [fileQuery, setFileQuery] = useState("");
  const [routeSort, setRouteSort] = useState<RouteSort>("size");

  const uploadId = useRef(0);
  const launchRead = useRef(false);
  const winsId = useRef(0);
  const prevWinsId = useRef(0);

  const bundle = useMemo(
    () => (graph ? sideBundle(graph, side) : { routes: [], trees: {} }),
    [graph, side],
  );
  const tree = bundle.trees[selected];
  const routeTotal = tree?.totalBytes ?? 0;
  const zoomRoot = (tree && zoomId ? findNode(tree, zoomId) : null) ?? tree;

  const importers = useMemo(() => {
    const ranked = bundle.importersByRoute?.[selected];
    if (ranked && ranked.length > 0) {
      return appOnly ? ranked.filter((r) => r.appFile) : ranked;
    }
    // Fallback for older payloads / JSONL without precomputed import-graph ranks.
    return rankImporters(tree, { appOnly });
  }, [bundle, selected, appOnly, tree]);

  const sharedHotspots = useMemo(() => {
    const scores = new Map<
      string,
      { label: string; path: string; routeCount: number; maxBytes: number }
    >();
    for (const route of bundle.routes) {
      const root = bundle.trees[route.route];
      if (!root) continue;
      walkTree(root, (n) => {
        if (n.kind !== "module" || !n.path || n.routeCount < 2) return;
        const prev = scores.get(n.path);
        if (!prev || n.selfBytes > prev.maxBytes) {
          scores.set(n.path, {
            label: n.label,
            path: n.path,
            routeCount: n.routeCount,
            maxBytes: n.selfBytes,
          });
        }
      });
    }
    return [...scores.values()]
      .sort((a, b) => b.maxBytes * b.routeCount - a.maxBytes * a.routeCount)
      .slice(0, 8);
  }, [bundle]);

  function selectRoute(route: string) {
    setSelected(route);
    setZoomId(null);
  }

  /** Open the tree on the module from a shared hotspot. */
  function jumpToHotspot(path: string) {
    const route = routeForModule(path, selected, bundle.routes, bundle.trees);
    setSelected(route);
    setZoomId(null);
    setWinId(null);
    setView("tree");
    setFileQuery(path);
  }

  /** Focus a win from compare. A resolved win only exists in the previous report, so its import (or route) may be gone. */
  function focusWin(w: Win) {
    const bestRoute =
      Object.entries(w.routes)
        .filter(([route]) => bundle.trees[route])
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? selected;
    const current = wins?.wins.some((x) => x.id === w.id) ?? false;
    selectRoute(bestRoute);
    setFileQuery(current ? w.edge.imported : w.edge.importer);
    setView("tree");
    setWinId(current ? w.id : null);
  }

  function jumpToPackage(pkg: PackageRow) {
    const target = pkg.topImporter ?? `node_modules/${pkg.package}`;
    const route = routeForModule(target, selected, bundle.routes, bundle.trees);
    selectRoute(route);
    setWinId(null);
    setView(pkg.topImporter ? "importers" : "tree");
    setFileQuery(pkg.topImporter ?? pkg.package);
    setAppOnly(false);
  }

  function switchSide(next: BundleSide) {
    setSide(next);
    if (!graph) return;
    const nextBundle = sideBundle(graph, next);
    if (!nextBundle.trees[selected] && nextBundle.routes[0]) {
      setSelected(nextBundle.routes[0].route);
    }
  }

  useEffect(() => {
    // `wimb open` serves `#src=` once, so a StrictMode re-run of this effect must not fetch again.
    if (!window.location.hash || launchRead.current) return;
    launchRead.current = true;
    const id = ++uploadId.current;
    setBusy(true);
    loadLaunchPayloadFromHash(window.location.hash)
      .then((p) => {
        if (!p || id !== uploadId.current) return;
        if (p.graph) {
          setGraph(p.graph);
          setSelected(sideBundle(p.graph, "client").routes[0]?.route ?? "/");
        }
        setWins(p.wins ?? null);
        setPrevWins(p.winsPrev ?? null);
        setFromLink(true);
        // Drop the (possibly huge) data from the address bar once loaded.
        history.replaceState(null, "", window.location.pathname + window.location.search);
      })
      .catch((err) => {
        if (id === uploadId.current) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (id === uploadId.current) setBusy(false);
      });
  }, []);

  async function onUpload(file: File | null) {
    if (!file) return;
    const id = ++uploadId.current;
    setBusy(true);
    setError(null);
    try {
      const next = await loadGraphFromFile(file);
      if (id !== uploadId.current) return;
      setGraph(next);
      setZoomId(null);
      setWinId(null);
      setWins(null);
      setPrevWins(null);
      setFromLink(false);
      setSelected(sideBundle(next, side).routes[0]?.route ?? "/");
    } catch (err) {
      if (id !== uploadId.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (id === uploadId.current) setBusy(false);
    }
  }

  async function onFolder(files: FileList | null) {
    if (!files?.length) return;
    // Top-level files of the picked folder only (webkitRelativePath = "<dir>/<name>").
    const top = (name: string) =>
      Array.from(files).find((f) => f.webkitRelativePath.split("/").length === 2 && f.name === name);
    const graphFile = top("bundle-graph.json");
    if (!graphFile) {
      setError("No bundle-graph.json in that folder. Pick the .wimb folder (run `wimb wins` first).");
      return;
    }
    await onUpload(graphFile);
    const winsFile = top("wins.json");
    if (winsFile) await onWins(winsFile);
    const prevFile = top("wins.prev.json");
    if (prevFile) await onPrevWins(prevFile);
  }

  async function onWins(file: File | null) {
    if (!file) return;
    const id = ++winsId.current;
    setError(null);
    try {
      const next = await loadWinsFromFile(file);
      if (id !== winsId.current) return;
      setWins(next);
      setFromLink(false);
      setWinId(null);
    } catch (err) {
      if (id !== winsId.current) return;
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onPrevWins(file: File | null) {
    if (!file) return;
    const id = ++prevWinsId.current;
    setError(null);
    try {
      const next = await loadWinsFromFile(file);
      if (id !== prevWinsId.current) return;
      setPrevWins(next);
    } catch (err) {
      if (id !== prevWinsId.current) return;
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const routeWins = useMemo(() => winsForRoute(wins, selected), [wins, selected]);
  const sortedWins = useMemo(() => {
    const list = safeWinsOnly ? routeWins.filter((w) => w.safety === "safe") : routeWins;
    return [...list].sort((a, b) => compareWinsForRoute(a, b, selected));
  }, [routeWins, selected, safeWinsOnly]);
  const activeWin = wins?.wins.find((w) => w.id === winId) ?? null;
  const hl = useMemo(
    () => (activeWin ? { target: activeWin.edge.imported, chain: activeWin.chain } : null),
    [activeWin],
  );
  const hits = useMemo(() => (tree ? collectHitAncestors(tree, hl) : undefined), [tree, hl]);
  const listedRoutes = useMemo(
    () =>
      wins && onlyWins ? bundle.routes.filter((r) => winsForRoute(wins, r.route).length > 0) : bundle.routes,
    [wins, onlyWins, bundle],
  );
  const deferredRouteQuery = useDeferredValue(routeQuery);
  const deferredFileQuery = useDeferredValue(fileQuery);
  const packageRows = useMemo(
    () => resolvePackages(wins?.packages, bundle.routes, bundle.trees),
    [wins?.packages, bundle.routes, bundle.trees],
  );
  const comparison = useMemo(
    () => (wins && prevWins ? compareWins(prevWins, wins) : null),
    [wins, prevWins],
  );
  const deltaByRoute = useMemo(() => {
    const m = new Map<string, number>();
    if (!comparison) return m;
    for (const r of comparison.routes) m.set(r.route, r.delta);
    return m;
  }, [comparison]);
  const visibleRoutes = useMemo(() => {
    const filtered = listedRoutes.filter((r) => includesQuery(r.route, deferredRouteQuery));
    if (routeSort === "delta" && comparison) {
      return [...filtered].sort(
        (a, b) =>
          compareRouteDelta(deltaByRoute.get(a.route), deltaByRoute.get(b.route)) ||
          b.totalBytes - a.totalBytes ||
          a.route.localeCompare(b.route),
      );
    }
    return filtered;
  }, [listedRoutes, deferredRouteQuery, routeSort, comparison, deltaByRoute]);
  const shownImporters = useMemo(
    () => importers.filter((row) => fileMatches(row.label, row.path, deferredFileQuery)),
    [importers, deferredFileQuery],
  );
  const queryHits = useMemo(
    () => (tree && deferredFileQuery.trim() ? collectQueryHits(tree, deferredFileQuery) : undefined),
    [tree, deferredFileQuery],
  );
  const recommended = useMemo(() => nextSafeWin(wins, selected), [wins, selected]);

  useEffect(() => {
    if (!deferredRouteQuery.trim() || visibleRoutes.some((r) => r.route === selected)) return;
    const next = visibleRoutes[0];
    if (!next) return;
    setSelected(next.route);
    setZoomId(null);
  }, [deferredRouteQuery, visibleRoutes, selected]);

  useEffect(() => {
    if (winId && !sortedWins.some((w) => w.id === winId)) setWinId(null);
  }, [sortedWins, winId]);
  const flBytes = firstLoadBytes(wins, selected);
  const saveBytes = safeSavings(wins, selected);
  const selectedDelta = comparison ? deltaForRoute(comparison, selected) : undefined;

  const hasServer = (graph?.sides?.server.routes.length ?? 0) > 0;

  function signedDelta(n: number): string {
    const abs = formatBytes(Math.abs(n));
    if (n === 0) return abs;
    return `${n < 0 ? "−" : "+"}${abs}`;
  }

  return (
    <div className="shell" aria-busy={busy || undefined}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className={graph ? "hero compact" : "hero"}>
        <p className="brand">Where Is My Banana</p>
        {graph ? null : <h1>Bundle forest</h1>}
        {graph ? null : <p className="lede">
          See which of <em>your</em> files pull the most into a route. Copy the agent prompt, build a
          forest locally, then open the JSON here — parsed in this browser only.
        </p>}
        <div className="upload" role="group" aria-label="Load graph and wins">
          {graph ? null : <CopyPromptButton />}
          <label className="upload-btn" title="On macOS press Cmd+Shift+. in the dialog to show hidden folders">
            Open .wimb folder
            <input
              type="file"
              disabled={busy}
              aria-label="Open .wimb folder"
              {...{ webkitdirectory: "" }}
              onChange={(e) => {
                const input = e.currentTarget;
                void onFolder(input.files);
                input.value = "";
              }}
            />
          </label>
          <label className="upload-btn">
            {busy ? "Parsing…" : "Open bundle-graph.json"}
            <input
              type="file"
              accept=".jsonl,.gz,.json,.jsonl.gz"
              disabled={busy}
              aria-label="Open bundle-graph.json"
              onChange={(e) => {
                const input = e.currentTarget;
                void onUpload(input.files?.[0] ?? null);
                input.value = "";
              }}
            />
          </label>

          <label className="upload-btn">
            {wins ? `wins.json (${wins.wins.length})` : "Open wins.json"}
            <input
              type="file"
              accept=".json"
              aria-label="Open wins.json"
              onChange={(e) => {
                const input = e.currentTarget;
                void onWins(input.files?.[0] ?? null);
                input.value = "";
              }}
            />
          </label>
          {wins ? (
            <label
              className="upload-btn upload-btn-secondary"
              title="Usually .wimb/wins.prev.json from verify --init or a previous wins run"
            >
              {prevWins ? "Previous loaded" : "Compare previous…"}
              <input
                type="file"
                accept=".json"
                aria-label="Open previous wins.json to compare"
                onChange={(e) => {
                  const input = e.currentTarget;
                  void onPrevWins(input.files?.[0] ?? null);
                  input.value = "";
                }}
              />
            </label>
          ) : null}
          <span className="meta" aria-live="polite">
            {busy
              ? "Parsing…"
              : graph
                ? `snapshot ${graph.meta.snapshotName ?? "local"} · ${bundle.routes.length} routes · ${side}`
                : "waiting for a graph"}
          </span>
        </div>
        {graph ? null : <p className="privacy">Nothing is uploaded or stored on the server. Graphs never leave your device.</p>}
        {error ? <p className="error" role="alert">{error}</p> : null}
        {fromLink ? (
          <p className="hint link-notice">
            This data was loaded from a link. Only copy prompts from it into a coding agent if you opened the link from your own <code>wimb open</code>.
          </p>
        ) : null}

        {graph ? (
          <div className="toolbar">
            <div className="seg" role="group" aria-label="Bundle side">
              <button
                type="button"
                className={side === "client" ? "active" : undefined}
                aria-pressed={side === "client"}
                onClick={() => switchSide("client")}
              >
                Client
              </button>
              <button
                type="button"
                className={side === "server" ? "active" : undefined}
                aria-pressed={side === "server"}
                onClick={() => switchSide("server")}
                disabled={!hasServer && graph.schemaVersion === 1}
                title={
                  hasServer || graph.schemaVersion === 2
                    ? "Server / RSC JS attribution"
                    : "Rebuild viz graph for server side (schema v2)"
                }
              >
                Server
              </button>
            </div>
            <div className="seg" role="group" aria-label="View mode">
              {VIEWS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  className={view === v.id ? "active" : undefined}
                  aria-pressed={view === v.id}
                  onClick={() => setView(v.id)}
                >
                  {v.label}
                </button>
              ))}
            </div>
            {view === "importers" ? (
              <label className="check">
                <input
                  type="checkbox"
                  checked={appOnly}
                  onChange={(e) => setAppOnly(e.target.checked)}
                />
                App files only
              </label>
            ) : null}
          </div>
        ) : null}
      </header>

      {!graph ? (
        <main id="main" className="empty empty-hero" tabIndex={-1}>
          <p>
            No graph loaded. Use <strong>Copy prompt</strong> in your editor, then{" "}
            <strong>Open .wimb folder</strong> (or <strong>Open bundle-graph.json</strong>) to load{" "}
            <code>.wimb/bundle-graph.json</code>.
          </p>
          <p className="empty-hint">
            After a fix loop, keep <code>wins.prev.json</code> next to <code>wins.json</code> and open the folder again to see what changed.
          </p>
        </main>
      ) : (
        <div className="layout">
          <aside className="sidebar" aria-label="Routes, wins, and hotspots">
            <h2 id="routes-heading">Routes</h2>
            <input
              className="sidebar-search"
              type="search"
              placeholder="Filter routes…"
              value={routeQuery}
              onChange={(e) => setRouteQuery(e.target.value)}
              aria-label="Filter routes"
              aria-controls="route-list"
            />
            {deferredRouteQuery.trim() ? (
              <p className="filter-count" aria-live="polite">
                {visibleRoutes.length} of {listedRoutes.length}
              </p>
            ) : null}
            {wins ? (
              <label className="check">
                <input
                  type="checkbox"
                  checked={onlyWins}
                  onChange={(e) => setOnlyWins(e.target.checked)}
                />
                Only routes with wins
              </label>
            ) : null}
            {comparison ? (
              <div className="seg route-sort" role="group" aria-label="Sort routes">
                <button
                  type="button"
                  className={routeSort === "size" ? "active" : undefined}
                  aria-pressed={routeSort === "size"}
                  onClick={() => setRouteSort("size")}
                >
                  By size
                </button>
                <button
                  type="button"
                  className={routeSort === "delta" ? "active" : undefined}
                  aria-pressed={routeSort === "delta"}
                  onClick={() => setRouteSort("delta")}
                >
                  By delta
                </button>
              </div>
            ) : null}
            {visibleRoutes.length === 0 ? (
              <p className="empty" role="status">No routes match.</p>
            ) : (
            <ul className="route-list" id="route-list" aria-labelledby="routes-heading">
              {visibleRoutes.map((r) => (
                <li key={r.route}>
                  <button
                    type="button"
                    className={r.route === selected ? "active" : undefined}
                    aria-current={r.route === selected ? "page" : undefined}
                    onClick={() => selectRoute(r.route)}
                  >
                    <span className="route-name">{r.route}</span>
                    <span className="route-bytes">
                      {formatBytes(r.totalBytes)}
                      {deltaByRoute.has(r.route) ? (
                        <span
                          className={
                            (deltaByRoute.get(r.route) ?? 0) < 0
                              ? "route-delta down"
                              : (deltaByRoute.get(r.route) ?? 0) > 0
                                ? "route-delta up"
                                : "route-delta"
                          }
                        >
                          {" "}
                          {signedDelta(deltaByRoute.get(r.route)!)}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            )}

            {comparison ? (
              <ComparePanel
                comparison={comparison}
                onSelectWin={focusWin}
                onSelectRoute={selectRoute}
                onClear={() => {
                  setPrevWins(null);
                  setRouteSort("size");
                }}
              />
            ) : null}

            {wins ? (
              <>
                <h2>Top wins{routeWins.length ? ` · ${selected}` : ""}</h2>
                {recommended ? (
                  <NextWinCard
                    win={recommended}
                    route={selected}
                    selected={winId === recommended.id}
                    onSelect={() => {
                      if (winId === recommended.id) {
                        setWinId(null);
                        return;
                      }
                      setWinId(recommended.id);
                      setFileQuery(recommended.edge.imported);
                      setView("tree");
                    }}
                  />
                ) : null}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={safeWinsOnly}
                    onChange={(e) => setSafeWinsOnly(e.target.checked)}
                  />
                  Safe only
                </label>
                {safeWinsOnly && routeWins.length > 0 ? (
                  <p className="filter-count">
                    {sortedWins.length} of {routeWins.length}
                  </p>
                ) : null}
                <WinsPanel
                  wins={sortedWins}
                  route={selected}
                  droppedWins={wins.droppedWins}
                  selectedId={winId}
                  onSelect={setWinId}
                />
              </>
            ) : null}

            {side === "client" && packageRows.length > 0 ? (
              <>
                <h2>Packages</h2>
                <p className="hint package-hint">
                  {wins?.packages?.length
                    ? "Heaviest node_modules in client first-load."
                    : "Heaviest node_modules in the client route trees."}{" "}
                  Click to jump to the top importer.
                </p>
                <PackagesPanel packages={packageRows.slice(0, 12)} onSelectPackage={jumpToPackage} />
              </>
            ) : null}

            {sharedHotspots.length > 0 ? (
              <>
                <h2>Shared hotspots</h2>
                <ul className="hotspots">
                  {sharedHotspots.map((h) => (
                    <li key={h.path}>
                      <button
                        type="button"
                        className="hotspot-jump"
                        title={`Show ${h.path} in the tree`}
                        aria-label={`Show ${h.label} (${h.path}) in the tree`}
                        onClick={() => jumpToHotspot(h.path)}
                      >
                        <strong>{h.label}</strong>
                        <span>
                          {formatBytes(h.maxBytes)} · {h.routeCount} routes
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </aside>

          <main className="main" id="main" tabIndex={-1} aria-label={`Route ${selected}`}>
            {wins ? (
              <div className="route-head">
                <strong>{selected}</strong>
                <span>
                  first load: {flBytes !== undefined ? formatBytes(flBytes) : "n/a"}
                </span>
                {selectedDelta ? (
                  <span
                    className={
                      selectedDelta.delta < 0
                        ? "route-delta down"
                        : selectedDelta.delta > 0
                          ? "route-delta up"
                          : "route-delta"
                    }
                  >
                    vs previous: {signedDelta(selectedDelta.delta)}
                  </span>
                ) : null}
                <span
                  className="save"
                  title="Predicted first-load drop from safe wins on this route. Same imported module counted once; capped at this route's first-load. A lazy import that only moves bytes into a preload counts as zero."
                >
                  safe savings available: {formatBytes(saveBytes)}
                </span>
              </div>
            ) : null}
            {view === "importers" || view === "tree" ? (
              <input
                className="file-search"
                type="search"
                placeholder={view === "importers" ? "Filter files…" : "Find in this route…"}
                value={fileQuery}
                onChange={(e) => setFileQuery(e.target.value)}
                aria-label={view === "importers" ? "Filter files" : "Find a module in this route"}
              />
            ) : null}
            {view === "importers" ? (
              <>
                <p className="hint">
                  Sorted by <strong>pulls in</strong> — import-graph closure weight on{" "}
                  <code>{selected}</code> ({side}). Expand a row to see the heaviest modules that
                  file drags in.
                  {deferredFileQuery.trim() ? ` ${shownImporters.length} of ${importers.length} files.` : ""}
                </p>
                {shownImporters.length === 0 ? (
                  <p className="empty" role="status">No files match this filter.</p>
                ) : (
                  <ImporterTable rows={shownImporters} listKey={`${side}:${selected}`} />
                )}
              </>
            ) : view === "ornaments" ? (
              <RouteGraph
                routes={visibleRoutes}
                trees={bundle.trees}
                selected={selected}
                onSelect={selectRoute}
              />
            ) : view === "routes" ? (
              <RoutesChart routes={visibleRoutes} selected={selected} onSelect={selectRoute} />
            ) : view === "treemap" || view === "icicle" || view === "sunburst" ? (
              zoomRoot ? (
                <>
                  <div className="crumbs">
                    <span>
                      {zoomRoot.label} · {formatBytes(zoomRoot.totalBytes)}
                    </span>
                    {zoomId && zoomRoot !== tree ? (
                      <button type="button" onClick={() => setZoomId(null)}>
                        Reset zoom
                      </button>
                    ) : null}
                    <span>Click a block to zoom in; hover for details. Slices under 0.4% hidden.</span>
                  </div>
                  {view === "treemap" ? (
                    <TreemapView root={zoomRoot} onZoom={(n) => setZoomId(n.id)} />
                  ) : view === "icicle" ? (
                    <IcicleView root={zoomRoot} onZoom={(n) => setZoomId(n.id)} />
                  ) : (
                    <SunburstView root={zoomRoot} onZoom={(n) => setZoomId(n.id)} />
                  )}
                </>
              ) : (
                <p className="empty">No tree for this route on the {side} side.</p>
              )
            ) : (
              <>
                <div className="cols">
                  <span>Module</span>
                  <span>Self</span>
                  <span>Subtree</span>
                  <span>Routes</span>
                  <span>% of route</span>
                </div>
                {deferredFileQuery.trim() ? (
                  <p className="hint" role="status">
                    {queryHits?.matches ?? 0} match{(queryHits?.matches ?? 0) === 1 ? "" : "es"} in this route.
                  </p>
                ) : null}
                {tree ? (
                  queryHits && queryHits.matches === 0 ? (
                    <p className="empty" role="status">No modules match this search on {selected}.</p>
                  ) : (
                    <ul className="forest">
                      <TreeNodeRow
                        node={tree}
                        depth={0}
                        routeTotal={routeTotal || 1}
                        hl={hl}
                        hits={hits}
                        query={deferredFileQuery}
                        queryHits={queryHits?.nodes}
                      />
                    </ul>
                  )
                ) : (
                  <p className="empty" role="status">No tree for this route on the {side} side.</p>
                )}
              </>
            )}
          </main>
        </div>
      )}

      <footer className="footer">
        <span>
          Where Is My Banana — see what your routes really pull in.
        </span>
        <a
          href="https://github.com/MaxwellCohen/where-is-my-banana"
          target="_blank"
          rel="noreferrer"
        >
          GitHub repo ↗
        </a>
      </footer>
    </div>
  );
}
