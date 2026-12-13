"use client";

import { memo, useEffect, useState } from "react";
import type { TreeNode } from "@/lib/types";
import { formatBytes } from "@/lib/format";
import { pathsMatch } from "@/lib/wins";
import { CopyPath } from "./CopyPath";

interface Props {
  node: TreeNode;
  depth: number;
  routeTotal: number;
  /** Selected win: target module + chain, for highlighting. */
  hl?: { target: string; chain: string[] } | null;
  /** Nodes that are, or contain, the highlighted target (see `collectHitAncestors`). */
  hits?: ReadonlySet<TreeNode>;
  /** File search: open every ancestor of a match. */
  query?: string;
  queryHits?: ReadonlySet<TreeNode>;
}

const MAX_CHILDREN = 100;

function hitKind(node: TreeNode, hl: Props["hl"]): "hit" | "chain" | null {
  if (!hl || node.kind !== "module") return null;
  const p = node.path ?? node.id;
  if (pathsMatch(p, hl.target)) return "hit";
  return hl.chain.some((c) => pathsMatch(p, c)) ? "chain" : null;
}

/** One pass over the tree: every node that is or contains the highlight target. */
export function collectHitAncestors(root: TreeNode, hl: Props["hl"]): Set<TreeNode> {
  const out = new Set<TreeNode>();
  if (!hl) return out;
  const visit = (node: TreeNode): boolean => {
    let found = hitKind(node, hl) === "hit";
    for (const c of node.children) if (visit(c)) found = true;
    if (found) out.add(node);
    return found;
  };
  visit(root);
  return out;
}

export const TreeNodeRow = memo(function TreeNodeRow({ node, depth, routeTotal, hl, hits, query, queryHits }: Props) {
  const hasChildren = node.children.length > 0;
  const hasHit = !node.cycle && Boolean(hits?.has(node));
  const q = query?.trim().toLowerCase() ?? "";
  const selfMatch =
    q.length > 0 &&
    (node.label.toLowerCase().includes(q) || (node.path ?? node.id).toLowerCase().includes(q));
  const expandForQuery = Boolean(q && queryHits?.has(node));
  const [open, setOpen] = useState((depth < 2 && !node.cycle) || hasHit || expandForQuery);
  const [limit, setLimit] = useState(MAX_CHILDREN);
  // Make sure a highlighted target or search match past the page size is rendered.
  const hitIndex = hasHit && hits ? node.children.findIndex((c) => hits.has(c)) : -1;
  let queryIndex = -1;
  if (q && queryHits) {
    for (let i = 0; i < node.children.length; i++) if (queryHits.has(node.children[i])) queryIndex = i;
  }
  const shown = Math.max(limit, hitIndex + 1, queryIndex + 1);
  // Auto-expand when a new highlight is selected, but let the user collapse it afterwards.
  useEffect(() => {
    if (hasHit || expandForQuery) setOpen(true);
  }, [hasHit, hits, expandForQuery]);
  const kind = hitKind(node, hl);
  const isOpen = open;

  const pct =
    routeTotal > 0 ? Math.min(100, Math.round((node.totalBytes / routeTotal) * 1000) / 10) : 0;

  return (
    <li className="tree-node">
      <div
        className={`tree-row${kind === "hit" ? " win-hit" : selfMatch ? " search-hit" : kind === "chain" ? " win-chain-hit" : ""}`}
        style={{ paddingLeft: `min(${depth * 1.1}rem, 20%)` }}>
        <span className="tree-name">
          <button
            type="button"
            className="tree-toggle"
            disabled={!hasChildren}
            aria-expanded={hasChildren ? isOpen : undefined}
            onClick={() => hasChildren && setOpen((v) => !v)}
          >
            {hasChildren ? (isOpen ? "▾" : "▸") : "·"}
          </button>
          <span className="tree-label" title={node.path ?? node.id}>
            {node.label}
            {node.cycle ? <span className="badge cycle">cycle</span> : null}
            {node.shared ? <span className="badge shared">shared</span> : null}
            {node.edgeKind === "async" ? <span className="badge async">async</span> : null}
            {node.edgeKind === "sync" ? <span className="badge sync">sync</span> : null}
            {node.routeCount > 1 ? (
              <span className="badge use">{node.routeCount}× use</span>
            ) : null}
          </span>
          {node.kind === "module" ? <CopyPath path={node.path ?? node.id} /> : null}
        </span>
        <span className="tree-metric" title="Self attributed bytes">
          {formatBytes(node.selfBytes)}
        </span>
        <span className="tree-metric" title="Subtree total">
          {formatBytes(node.totalBytes)}
        </span>
        <span className="tree-metric" title="Routes using this module">
          {node.routeCount}
        </span>
        <span className="tree-pct" title="% of route total">
          <span className="bar" style={{ width: `${pct}%` }} />
          <span className="pct-label">{pct}%</span>
        </span>
      </div>
      {isOpen && hasChildren ? (
        <ul className="tree-children">
          {node.children.slice(0, shown).map((child) => (
            <TreeNodeRow
              key={`${child.id}:${child.edgeKind ?? ""}`}
              node={child}
              depth={depth + 1}
              routeTotal={routeTotal}
              hl={hl}
              hits={hits}
              query={query}
              queryHits={queryHits}
            />
          ))}
          {node.children.length > shown ? (
            <li className="tree-node">
              <button type="button" className="tree-toggle" onClick={() => setLimit(shown + MAX_CHILDREN)}>
                Show {Math.min(MAX_CHILDREN, node.children.length - shown)} more ({node.children.length - shown} hidden)
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
});
