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
  parseWinsReport,
  nextSafeWin,
  safeSavings,
  winsForRoute,
  type Win,
  type WinsReport,
} from "@/lib/wins";

type ViewMode = "importers" | "tree" | "treemap" | "icicle" | "sunburst" | "ornaments" | "routes";
type RouteSort = "size" | "delta" | "name" | "modules";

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
  const [report, setWins] = useState<WinsReport | null>(null);
  const wins = side === "client" ? report : null;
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
  const [revision, setRevision] = useState(0);
  const [demo, setDemo] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [fileSort, setFileSort] = useState<"pullBytes" | "selfBytes" | "routeCount">("pullBytes");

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
    setWinId(null);
    setZoomId(null);
    if (next === "server" && routeSort === "delta") setRouteSort("size");
    setSide(next);
    if (!graph) return;
    const nextBundle = sideBundle(graph, next);
    if (!nextBundle.trees[selected] && nextBundle.routes[0]) {
      setSelected(nextBundle.routes[0].route);
    }
  }

  function openGraph(next: VizGraph, report: WinsReport | null) {
    const nextSide = sideBundle(next, "server").routes.length &&
      (side === "server" || !sideBundle(next, "client").routes.length) ? "server" : "client";
    setGraph(next);
    setSide(nextSide);
    selectRoute(sideBundle(next, nextSide).routes[0]?.route ?? "/");
    setWins(report);
    setOnlyWins(false);
    setRouteQuery("");
    setFileQuery("");
    setRouteSort("size");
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
        if (p.graph) openGraph(p.graph, p.wins ?? null);
        else setWins(p.wins ?? null);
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

  async function showDemo() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/demo-wins.json");
      if (!response.ok) throw new Error("Could not load the example report.");
      setWins(parseWinsReport(await response.json()));
      setDemo(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function loadFiles(file: File | null, report?: File, previous?: File) {
    if (busy || (!file && !report && !previous)) return;
    const id = ++uploadId.current;
    setBusy(true);
    setError(null);
    try {
      const [next, results, prior] = await Promise.all([
        file ? loadGraphFromFile(file) : null,
        report ? loadWinsFromFile(report) : null,
        previous ? loadWinsFromFile(previous) : null,
      ]);
      if (id !== uploadId.current) return;
      if (!file && !report) {
        setPrevWins(prior);
        return;
      }
      setPrevWins(prior ?? (!graph && !demo && !report ? prevWins : null));
      if (report || graph || demo) setFromLink(false);
      if (!prior && routeSort === "delta") setRouteSort("size");
      setDemo(false);
      setShowFiles(false);
      setRevision(id);
      if (next) openGraph(next, results ?? (!graph && !demo ? wins : null));
      else {
        setWins(results);
        setWinId(null);
        setOnlyWins(false);
        if (graph && side === "server" && sideBundle(graph, "client").routes.length) switchSide("client");
      }
    } catch (err) {
      if (id === uploadId.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (id === uploadId.current) setBusy(false);
    }
  }

  function onFolder(files: FileList | null) {
    if (!files?.length) return;
    const top = Array.from(files).filter((f) => f.webkitRelativePath.split("/").length === 2);
    const file = top.find((f) => f.name === "bundle-graph.json");
    if (!file) {
      setError("No bundle-graph.json in that folder. Pick the .wimb folder or open wins.json directly.");
      return;
    }
    void loadFiles(file, top.find((f) => f.name === "wins.json"), top.find((f) => f.name === "wins.prev.json"));
  }

  function onDrop(files: File[]) {
    const report = files.find((f) => f.name === "wins.json");
    const previous = files.find((f) => f.name === "wins.prev.json");
    const graphs = files.filter((f) => f !== report && f !== previous);
    if (previous && !report && (!wins || graphs.length || demo)) {
      setError("Open wins.json before adding a previous report.");
      return;
    }
    if (graphs.length > 1 || graphs.some((f) => !/\.(jsonl?|gz|gzip)$/i.test(f.name))) {
      setError("Drop one graph and optionally wins.json. For folders, use Open .wimb folder.");
      return;
    }
    void loadFiles(graphs[0] ?? null, report, previous);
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
    if (routeSort === "name") return filtered.sort((a, b) => a.route.localeCompare(b.route));
    if (routeSort === "modules") return filtered.sort((a, b) => b.moduleCount - a.moduleCount);
    return filtered.sort((a, b) => b.totalBytes - a.totalBytes);
  }, [listedRoutes, deferredRouteQuery, routeSort, comparison, deltaByRoute]);
  const shownImporters = useMemo(
    () => importers.filter((row) => fileMatches(row.label, row.path, deferredFileQuery) ||
      row.topDeps?.some((dep) => fileMatches(dep.label, dep.path, deferredFileQuery)))
      .sort((a, b) => b[fileSort] - a[fileSort]),
    [importers, deferredFileQuery, fileSort],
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
    if (graph && winId && !sortedWins.some((w) => w.id === winId)) setWinId(null);
  }, [graph, sortedWins, winId]);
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
    <div className="shell" aria-busy={busy || undefined}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        if (!busy) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!busy) onDrop(Array.from(e.dataTransfer.files));
      }}
    >
      {dragging && <div className="drop-overlay">Drop a graph, wins.json, or both</div>}

      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className={graph || wins ? "hero compact" : "hero"}>
        <p className="brand">Where Is My Banana</p>
        {graph || wins ? null : <h1>Bundle forest</h1>}
        {graph || wins ? null : <p className="lede">
          See which of <em>your</em> files pull the most into a route. Copy the agent prompt, build a
          forest locally, then open the JSON here — parsed in this browser only.
        </p>}
        {(graph || wins) && (
          <button type="button" className="file-toggle" aria-expanded={showFiles}
            aria-controls="open-files" onClick={() => setShowFiles(!showFiles)}>
            {showFiles ? "Hide file controls" : "Files"}
          </button>
        )}
        <div id="open-files" role="group" aria-label="Load graph and wins" className={showFiles ? "upload visible" : "upload"}>
          {graph || wins ? null : <CopyPromptButton />}
          {!graph && !wins && (
            <button type="button" className="copy-prompt-btn" disabled={busy} onClick={showDemo}>
              Try example report
            </button>
          )}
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
              accept=".jsonl,.gz,.gzip,.json,.jsonl.gz"
              disabled={busy}
              aria-label="Open bundle-graph.json"
              onChange={(e) => {
                const input = e.currentTarget;
                void loadFiles(input.files?.[0] ?? null);
                input.value = "";
              }}
            />
          </label>

          <label className="upload-btn">
            {report ? `wins.json (${report.wins.length})` : "Open wins.json"}
            <input
              type="file"
              accept=".json" disabled={busy}
              aria-label="Open wins.json"
              onChange={(e) => {
                const input = e.currentTarget;
                void loadFiles(null, input.files?.[0]);
                input.value = "";
              }}
            />
          </label>
          {wins && !demo ? (
            <label
              className="upload-btn upload-btn-secondary"
              title="Usually .wimb/wins.prev.json from verify --init or a previous wins run"
            >
              {prevWins ? "Previous loaded" : "Compare previous…"}
              <input
                type="file"
                accept=".json" disabled={busy}
                aria-label="Open previous wins.json to compare"
                onChange={(e) => {
                  const input = e.currentTarget;
                  void loadFiles(null, undefined, input.files?.[0]);
                  input.value = "";
                }}
              />
            </label>
          ) : null}
          {(graph || wins) && (
            <button type="button" className="copy-prompt-btn" disabled={busy} onClick={() => {
              setShowFiles(false);
              setGraph(null);
              setPrevWins(null);
              setFromLink(false);
              setSafeWinsOnly(false);
              setFileSort("pullBytes");
              setWins(null);
              setDemo(false);
              setWinId(null);
              setSide("client");
              setView("importers");
              setError(null);
              setAppOnly(true);
              setRouteSort("size");
            }}>Close analysis</button>
          )}
          <span className="meta" aria-live="polite">
            {busy
              ? "Parsing…"
              : graph
                ? `snapshot ${graph.meta.snapshotName ?? "local"} · ${bundle.routes.length} routes · ${side}`
                : wins ? `${wins.routes.length} routes · ${wins.byteSource}` : "Drop a graph or wins.json here"}
          </span>
        </div>
        {graph || wins ? null : <p className="privacy">Nothing is uploaded or stored on the server. Graphs never leave your device.</p>}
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
                disabled={!sideBundle(graph, "client").routes.length}
                onClick={() => switchSide("client")}
              >
                Client
              </button>
              <button
                type="button"
                className={side === "server" ? "active" : undefined}
                aria-pressed={side === "server"}
                onClick={() => switchSide("server")}
                disabled={!hasServer}
                title={
                  hasServer
                    ? "Server / RSC JS attribution"
                    : "No server routes in this graph"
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

      {!graph && wins ? (
        <main id="main" tabIndex={-1} key={revision} className="main">
          <h2>{demo ? "Example report" : "All wins"}</h2>
          <p className="hint">{demo ? "Select a saving to see the import chain and suggested edit." :
            "Open the matching graph to explore savings by route."}</p>
          {comparison && <ComparePanel comparison={comparison} onSelectWin={(win) => setWinId(win.id)}
            onClear={() => setPrevWins(null)} />}
          <WinsPanel wins={wins.wins} droppedWins={wins.droppedWins} selectedId={winId} onSelect={setWinId} />
        </main>
      ) : !graph ? (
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
            <div className="filters">
              <select aria-label="Sort routes" value={routeSort} onChange={(e) => setRouteSort(e.target.value as RouteSort)}>
                <option value="size">Largest first</option>
                <option value="name">Route A–Z</option>
                <option value="modules">Most modules</option>
                {comparison && <option value="delta">By delta</option>}
              </select>
              {(routeQuery || onlyWins) && (
                <button type="button" className="show-more" onClick={() => {
                  setRouteQuery("");
                  setOnlyWins(false);
                }}>Clear route filters</button>
              )}
            </div>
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

          <main key={revision} className="main" id="main" tabIndex={-1} aria-label={`Route ${selected}`}>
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
                placeholder={view === "importers" ? "Filter files and top dependencies…" : "Find in this route…"}
                value={fileQuery}
                onChange={(e) => setFileQuery(e.target.value)}
                aria-label={view === "importers" ? "Filter files" : "Find a module in this route"}
              />
            ) : null}
            {view === "importers" ? (
              <>
                <p className="hint">
                  <strong>Pulls in</strong> includes transitive imports on{" "}
                  <code>{selected}</code> ({side}). Expand a row to see the heaviest modules that
                  file drags in.
                  {deferredFileQuery.trim() ? ` ${shownImporters.length} of ${importers.length} files.` : ""}
                </p>
                <div className="filters">
                  <select aria-label="Sort files" value={fileSort} onChange={(e) => setFileSort(e.target.value as typeof fileSort)}>
                    <option value="pullBytes">Largest pull first</option>
                    <option value="selfBytes">Largest self first</option>
                    <option value="routeCount">Most routes</option>
                  </select>
                </div>
                {shownImporters.length === 0 ? (
                  <p className="empty" role="status">No files match this filter.</p>
                ) : (
                  <ImporterTable rows={shownImporters} listKey={`${side}:${selected}:${fileSort}`} />
                )}
              </>
            ) : view === "ornaments" ? (
              <RouteGraph
                key={side}
                routes={visibleRoutes}
                trees={bundle.trees}
                selected={selected}
                onSelect={selectRoute}
              />
            ) : view === "routes" ? (
              <RoutesChart key={side} bundle={bundle} routes={visibleRoutes} selected={selected} onSelect={selectRoute} />
            ) : view === "treemap" || view === "icicle" || view === "sunburst" ? (
              zoomRoot ? (
                <>
                  <div className="crumbs">
                    <span>
                      {zoomRoot.label} · {formatBytes(zoomRoot.totalBytes)}
                    </span>
                    {zoomId && zoomRoot !== tree ? (
                      <button type="button" onClick={() => setZoomId(null)}>
                        Back to route
                      </button>
                    ) : null}
                    <span>Select a block to explore its imports. Hover for details.</span>
                  </div>
                  {view === "treemap" ? (
                    <TreemapView key={side + selected} root={zoomRoot} onZoom={(n) => setZoomId(n.id)} />
                  ) : view === "icicle" ? (
                    <IcicleView key={side + selected} root={zoomRoot} onZoom={(n) => setZoomId(n.id)} />
                  ) : (
                    <SunburstView key={side + selected} root={zoomRoot} onZoom={(n) => setZoomId(n.id)} />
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
