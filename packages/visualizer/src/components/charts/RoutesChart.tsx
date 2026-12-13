"use client";

import { useMemo, useState } from "react";
import { walkTree } from "@/lib/tree-utils";
import { CopyPath } from "../CopyPath";
import { formatBytes } from "@/lib/format";
import type { RouteSummary, TreeNode, VizSide } from "@/lib/types";

function moduleSizes(tree: TreeNode) {
  const sizes = new Map<string, number>();
  walkTree(tree, (node) => {
    if (node.kind !== "module" || node.cycle || node.shared) return;
    const path = node.path || node.id;
    sizes.set(path, Math.max(sizes.get(path) ?? 0, node.selfBytes));
  });
  return sizes;
}

function signedBytes(bytes: number) {
  return (bytes > 0 ? "+" : bytes < 0 ? "−" : "") + formatBytes(Math.abs(bytes));
}

function RouteComparison({ bundle, selected }: { bundle: VizSide; selected: string }) {
  const [baseline, setBaseline] = useState("");
  const current = bundle.trees[selected];
  const base = baseline && baseline !== selected ? bundle.trees[baseline] : undefined;
  const changes = useMemo(() => {
    if (!current || !base) return [];
    const before = moduleSizes(base);
    const after = moduleSizes(current);
    return Array.from(new Set([...before.keys(), ...after.keys()]), (path) => ({
      path,
      delta: (after.get(path) ?? 0) - (before.get(path) ?? 0),
    })).filter(({ delta }) => delta !== 0)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 10);
  }, [current, base]);
  if (!current || bundle.routes.length < 2) return null;
  return (
    <section className="comparison">
      <label className="filters">
        Compare {selected} with
        <select value={base ? baseline : ""} onChange={(e) => setBaseline(e.target.value)}>
          <option value="">Choose a route</option>
          {bundle.routes.filter((r) => r.route !== selected && bundle.trees[r.route]).map((r) => (
            <option key={r.route} value={r.route}>{r.route}</option>
          ))}
        </select>
      </label>
      {base && (
        <>
          <p role="status">
            <strong>{signedBytes(current.totalBytes - base.totalBytes)}</strong> on {selected} relative to {baseline}
          </p>
          <p className="hint">{changes.length
            ? "Largest changes in attributed bytes by module path. These may not add up to the route difference."
            : "No differences in attributed module sizes."}</p>
          <ul>
            {changes.map(({ path, delta }) => (
              <li key={path}>
                <span>{path} <CopyPath path={path} /></span>
                <strong className={delta > 0 ? "larger" : "smaller"}>{signedBytes(delta)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function RoutesChart({
  bundle,
  routes,
  selected,
  onSelect,
}: {
  bundle: VizSide;
  routes: RouteSummary[];
  selected: string;
  onSelect: (route: string) => void;
}) {
  const max = routes.reduce((largest, route) => Math.max(largest, route.totalBytes), 1);
  return (
    <>
      <RouteComparison bundle={bundle} selected={selected} />
      <ul className="bars">
      {routes.map((r) => (
        <li key={r.route}>
          <button type="button" aria-pressed={r.route === selected} title={r.route} className={r.route === selected ? "active" : undefined} onClick={() => onSelect(r.route)}>
            <span className="bar-label">{r.route}</span>
            <span className="bar-track">
              <span className="bar-fill" style={{ width: `${(r.totalBytes / max) * 100}%` }} />
            </span>
            <span className="bar-value">
              {formatBytes(r.totalBytes)} · {r.moduleCount} mods
            </span>
          </button>
        </li>
      ))}
      </ul>
    </>
  );
}
