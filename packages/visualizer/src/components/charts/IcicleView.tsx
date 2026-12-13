"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ZoomableSvg } from "./ZoomableSvg";
import { formatBytes } from "@/lib/format";
import { layoutPartition, nodeColor } from "@/lib/viz-layout";
import { buttonProps } from "@/lib/a11y";
import type { TreeNode } from "@/lib/types";

const ROW = 34;
const DEPTH = 12;

export function IcicleView({ root, onZoom }: { root: TreeNode; onZoom: (n: TreeNode) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const arcs = useMemo(() => layoutPartition(root, DEPTH), [root]);
  const maxDepth = arcs.reduce((m, a) => Math.max(m, a.depth), 0);
  return (
    <div ref={container}>
      <ZoomableSvg key={root.id} width={width} height={(maxDepth + 1) * ROW} label={`Icicle chart of ${root.label}, ${formatBytes(root.totalBytes)}, ${arcs.length} blocks`}>
        {arcs.map(({ node, depth, a0, a1 }) => {
          const x = a0 * width;
          const w = (a1 - a0) * width;
          const chars = Math.floor((w - 9) / 7);
          return (
            <g
              key={`${node.id}:${depth}:${a0}`}
              {...(node.children.length ? buttonProps(`Zoom into ${node.label}, ${formatBytes(node.totalBytes)}`, () => onZoom(node)) : {})}
            >
              <rect
                x={x}
                y={depth * ROW}
                width={Math.max(w - 1, 0)}
                height={ROW - 1}
                fill={depth === 0 ? "var(--bg2)" : nodeColor(node)}
                fillOpacity={0.85}
              >
                <title>{`${node.path ?? node.label}\n${formatBytes(node.totalBytes)} subtree`}</title>
              </rect>
              {w > 44 ? (
                <text x={x + 4} y={depth * ROW + 21} className="chart-label">
                  {node.label.length > chars ? `…${node.label.slice(1 - chars)}` : node.label}
                </text>
              ) : null}
            </g>
          );
        })}
      </ZoomableSvg>
    </div>
  );
}
