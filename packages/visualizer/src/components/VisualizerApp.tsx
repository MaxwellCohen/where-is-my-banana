"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { rankImporters } from "@/lib/importers";
import { loadGraphFromFile } from "@/lib/load-graph";
import { loadLaunchPayloadFromHash } from "@/lib/url-payload";
import type { BundleSide, VizGraph, VizSide } from "@/lib/types";
import { formatBytes } from "@/lib/format";
import { TreeNodeRow, collectHitAncestors } from "./TreeNodeRow";
import { ImporterTable } from "./ImporterTable";
import { CopyPromptButton } from "./CopyPromptButton";
import { WinsPanel } from "./WinsPanel";
import { TreemapView } from "./charts/TreemapView";
import { IcicleView } from "./charts/IcicleView";
import { SunburstView } from "./charts/SunburstView";
import { RouteGraph } from "./charts/RouteGraph";
import { RoutesChart } from "./charts/RoutesChart";
import { findNode } from "@/lib/viz-layout";
import { walkTree } from "@/lib/tree-utils";
import {
  firstLoadBytes,
  loadWinsFromFile,
  parseWinsReport,
  safeSavings,
  winsForRoute,
  type WinsReport,
} from "@/lib/wins";

type ViewMode = "importers" | "tree" | "treemap" | "icicle" | "sunburst" | "ornaments" | "routes";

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
  const [winId, setWinId] = useState<string | null>(null);
  const [onlyWins, setOnlyWins] = useState(false);
  const [zoomId, setZoomId] = useState<string | null>(null);

  const uploadId = useRef(0);
  const [routeQuery, setRouteQuery] = useState("");
  const [order, setOrder] = useState("size");
  const [revision, setRevision] = useState(0);
  const [demo, setDemo] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const [dragging, setDragging] = useState(false);
  const clientWins = side === "client" ? wins : null;

  const bundle = useMemo(
    () => (graph ? sideBundle(graph, side) : { routes: [], trees: {} }),
    [graph, side],
  );
  const tree = bundle.trees[selected];
  const routeTotal = tree?.totalBytes ?? 0;
  const zoomRoot = useMemo(
    () => (tree && zoomId ? findNode(tree, zoomId) : null) ?? tree,
    [tree, zoomId],
  );

  const importers = useMemo(() => {
    if (view !== "importers") return [];
    const ranked = bundle.importersByRoute?.[selected];
    if (ranked && ranked.length > 0) {
      return appOnly ? ranked.filter((r) => r.appFile) : ranked;
    }
    // Fallback for older payloads / JSONL without precomputed import-graph ranks.
    return rankImporters(tree, { appOnly });
  }, [bundle, selected, appOnly, tree, view]);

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
    setWinId(null);
    setSelected(route);
    setZoomId(null);
  }

  function switchSide(next: BundleSide) {
    setZoomId(null);
    setWinId(null);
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
  }

  useEffect(() => {
    if (!window.location.hash) return;
    const id = ++uploadId.current;
    setBusy(true);
    loadLaunchPayloadFromHash(window.location.hash)
      .then((p) => {
        if (!p || id !== uploadId.current) return;
        if (p.graph) openGraph(p.graph, p.wins ?? null);
        else setWins(p.wins ?? null);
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

  async function loadFiles(file: File | null, report?: File) {
    if (busy || (!file && !report)) return;
    const id = ++uploadId.current;
    setBusy(true);
    setError(null);
    try {
      const [next, results] = await Promise.all([
        file ? loadGraphFromFile(file) : null,
        report ? loadWinsFromFile(report) : null,
      ]);
      if (id !== uploadId.current) return;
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
    void loadFiles(file, top.find((f) => f.name === "wins.json"));
  }

  function onDrop(files: File[]) {
    const report = files.find((f) => f.name === "wins.json");
    const graphs = files.filter((f) => f !== report);
    if (graphs.length > 1 || graphs.some((f) => !/\.(jsonl?|gz|gzip)$/i.test(f.name))) {
      setError("Drop one graph and optionally wins.json. For folders, use Open .wimb folder.");
      return;
    }
    void loadFiles(graphs[0] ?? null, report);
  }

  const routeWins = useMemo(() => winsForRoute(clientWins, selected), [clientWins, selected]);
  const sortedWins = useMemo(
    () => [...routeWins].sort((a, b) => b.routes[selected] - a.routes[selected]),
    [routeWins, selected],
  );
  const activeWin = routeWins.find((w) => w.id === winId) ?? null;
  const hl = useMemo(
    () => (activeWin ? { target: activeWin.edge.imported, chain: activeWin.chain } : null),
    [activeWin],
  );
  const hits = useMemo(() => (tree ? collectHitAncestors(tree, hl) : undefined), [tree, hl]);
  const winRoutes = useMemo(
    () => new Set(clientWins?.wins.flatMap((win) => Object.keys(win.routes))),
    [clientWins],
  );
  const visibleRoutes = useMemo(() => {
    const query = routeQuery.trim().toLowerCase();
    return bundle.routes.filter((r) =>
      (!clientWins || !onlyWins || winRoutes.has(r.route)) && r.route.toLowerCase().includes(query)
    ).sort((a, b) => order === "name" ? a.route.localeCompare(b.route)
      : order === "modules" ? b.moduleCount - a.moduleCount : b.totalBytes - a.totalBytes);
  }, [bundle, routeQuery, order, clientWins, onlyWins, winRoutes]);
  const flBytes = firstLoadBytes(clientWins, selected);
  const saveBytes = safeSavings(clientWins, selected);

  const hasServer = (graph?.sides?.server.routes.length ?? 0) > 0;

  return (
    <div className="shell"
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
        <div id="open-files" className={showFiles ? "upload visible" : "upload"}>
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
              onChange={(e) => {
                const input = e.currentTarget;
                void loadFiles(input.files?.[0] ?? null);
                input.value = "";
              }}
            />
          </label>

          <label className="upload-btn">
            {wins ? `wins.json (${wins.wins.length})` : "Open wins.json"}
            <input
              type="file"
              accept=".json"
              disabled={busy}
              onChange={(e) => {
                const input = e.currentTarget;
                void loadFiles(null, input.files?.[0]);
                input.value = "";
              }}
            />
          </label>
          {(graph || wins) && (
            <button type="button" className="copy-prompt-btn" disabled={busy} onClick={() => {
              setShowFiles(false);
              setGraph(null);
              setWins(null);
              setDemo(false);
              setWinId(null);
              setSide("client");
              setView("importers");
              setError(null);
              setAppOnly(true);
              setOrder("size");
            }}>Close analysis</button>
          )}
          <span className="meta" role="status">
            {graph
              ? `snapshot ${graph.meta.snapshotName ?? "local"} · ${bundle.routes.length} routes · ${side}`
              : wins ? `${wins.routes.length} routes · ${wins.byteSource}` : "Drop a graph or wins.json here"}
          </span>
        </div>
        {graph || wins ? null : <p className="privacy">Nothing is uploaded or stored on the server. Graphs never leave your device.</p>}
        {error ? <p className="error" role="alert">{error}</p> : null}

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
        <main key={revision} className="main">
          <h2>{demo ? "Example report" : "All wins"}</h2>
          <p className="hint">{demo ? "Select a saving to see the import chain and suggested edit." :
            "Open the matching graph to explore savings by route."}</p>
          <WinsPanel wins={wins.wins} droppedWins={wins.droppedWins} selectedId={winId} onSelect={setWinId} />
        </main>
      ) : !graph ? (
        <p className="empty empty-hero">
          No graph loaded. Use <strong>Copy prompt</strong> in your editor, then{" "}
          <strong>Open .wimb folder</strong> (or <strong>Open bundle-graph.json</strong>) to load <code>.wimb/bundle-graph.json</code>.
        </p>
      ) : (
        <div className="layout">
          <aside className="sidebar">
            <h2 aria-live="polite">Routes · {visibleRoutes.length} of {bundle.routes.length}</h2>
            <div className="filters">
              <input type="search" aria-label="Search routes" placeholder="Search routes" value={routeQuery}
                onChange={(e) => setRouteQuery(e.target.value)} />
              <select aria-label="Sort routes" value={order} onChange={(e) => setOrder(e.target.value)}>
                <option value="size">Largest first</option>
                <option value="name">Route A–Z</option>
                <option value="modules">Most modules</option>
              </select>
            </div>
            {clientWins ? (
              <label className="check">
                <input
                  type="checkbox"
                  checked={onlyWins}
                  onChange={(e) => setOnlyWins(e.target.checked)}
                />
                Only routes with wins
              </label>
            ) : null}
            {!visibleRoutes.length && <p role="status">No matching routes.</p>}
            {(routeQuery || (clientWins && onlyWins)) && (
              <button type="button" className="show-more" onClick={() => {
                setRouteQuery("");
                setOnlyWins(false);
              }}>Clear route filters</button>
            )}
            <ul className="route-list">
              {visibleRoutes.map((r) => (
                <li key={r.route}>
                  <button
                    type="button"
                    className={r.route === selected ? "active" : undefined}
                    aria-current={r.route === selected ? "true" : undefined}
                    onClick={() => selectRoute(r.route)}
                  >
                    <span className="route-name">{r.route}</span>
                    <span className="route-bytes">{formatBytes(r.totalBytes)}</span>
                  </button>
                </li>
              ))}
            </ul>

            {clientWins ? (
              <>
                <h2>Top wins{routeWins.length ? ` · ${selected}` : ""}</h2>
                <WinsPanel wins={sortedWins} route={selected} droppedWins={clientWins.droppedWins} selectedId={winId} onSelect={setWinId} />
              </>
            ) : null}

            {sharedHotspots.length > 0 ? (
              <>
                <h2>Shared hotspots</h2>
                <ul className="hotspots">
                  {sharedHotspots.map((h) => (
                    <li key={h.path}>
                      <strong title={h.path}>{h.label}</strong>
                      <span>
                        {formatBytes(h.maxBytes)} · {h.routeCount} routes
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </aside>

          <main key={revision} className="main">
            {clientWins ? (
              <div className="route-head">
                <strong>{selected}</strong>
                <span>
                  first load: {flBytes !== undefined ? formatBytes(flBytes) : "n/a"}
                </span>
                <span className="save">{clientWins.byteSource} safe savings: {formatBytes(saveBytes)}</span>
              </div>
            ) : (
              <div className="route-head">
                <strong>{selected}</strong>
                <span>{formatBytes(routeTotal)} · {side}</span>
              </div>
            )}
            {!visibleRoutes.length && (view === "routes" || view === "ornaments") ? (
              <p className="empty">Clear the route filters to see the chart.</p>
            ) : view === "importers" ? (
              <>
                <p className="hint">
                  <strong>Pulls in</strong> includes transitive imports on{" "}
                  <code>{selected}</code> ({side}). Expand a row to see the heaviest modules that
                  file drags in.
                </p>
                <ImporterTable rows={importers} />
              </>
            ) : view === "ornaments" ? (
              <RouteGraph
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
                {tree ? (
                  <ul className="forest">
                    <TreeNodeRow key={side + selected} node={tree} depth={0} routeTotal={routeTotal || 1} hl={hl} hits={hits} />
                  </ul>
                ) : (
                  <p className="empty">No tree for this route on the {side} side.</p>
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
