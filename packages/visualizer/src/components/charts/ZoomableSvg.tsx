"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

const MIN_ZOOM = 0.3;
const MAX_ZOOM = 6;

interface View {
  k: number;
  x: number;
  y: number;
}

const RESET: View = { k: 1, x: 0, y: 0 };

export function ZoomableSvg({
  width,
  height,
  className = "chart",
  style,
  label,
  children,
}: {
  width: number;
  height: number;
  className?: string;
  style?: CSSProperties;
  label: string;
  children: ReactNode;
}) {
  const [view, setView] = useState<View>(RESET);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: number; px: number; py: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  function zoomAt(factor: number, cx: number, cy: number) {
    setView((v) => {
      const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * factor));
      const f = k / v.k;
      return { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    });
  }


  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return; // plain scroll still scrolls the page
      e.preventDefault();
      const matrix = el.getScreenCTM();
      if (!matrix) return;
      const c = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
      zoomAt(Math.exp(-e.deltaY * 0.01), c.x, c.y);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <>
      <div className="graph-filter chart-tools" role="group" aria-label="Chart controls">
        <button type="button" aria-label="Zoom in" disabled={view.k >= MAX_ZOOM} onClick={() => zoomAt(1.25, width / 2, height / 2)}>
          +
        </button>
        <button type="button" aria-label="Zoom out" disabled={view.k <= MIN_ZOOM} onClick={() => zoomAt(0.8, width / 2, height / 2)}>
          −
        </button>
        <output aria-label="Zoom level">{Math.round(view.k * 100)}%</output>
        <button type="button" onClick={() => setView(RESET)}>Reset view</button>
        <span className="hint">Drag to pan · Ctrl/⌘ + scroll to zoom</span>
      </div>
      <svg
        ref={svgRef}
        className={className}
        viewBox={`0 0 ${width} ${height}`}
        style={{ ...style, touchAction: view.k > 1 ? "none" : "pan-y pinch-zoom", cursor: "grab", overflow: "hidden" }}
        role="group"
        aria-label={label}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          suppressClick.current = false;
          if (e.pointerType === "touch" && view.k <= 1) return;
          (e.target as Element).setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, px: e.clientX, py: e.clientY, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          const dx = e.clientX - d.px;
          const dy = e.clientY - d.py;
          if (!d.moved) {
            if (Math.hypot(dx, dy) < 4) return;
            d.moved = true;
          }
          const matrix = e.currentTarget.getScreenCTM();
          if (!matrix) return;
          const s = 1 / matrix.a;
          d.px = e.clientX;
          d.py = e.clientY;
          setView((v) => ({ ...v, x: v.x + dx * s, y: v.y + dy * s }));
        }}
        onLostPointerCapture={(e) => {
          if (drag.current?.id === e.pointerId) drag.current = null;
        }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerUp={(e) => {
          if (drag.current?.id !== e.pointerId) return;
          suppressClick.current = drag.current.moved;
          drag.current = null;
        }}
        onClickCapture={(e) => {
          if (suppressClick.current && e.detail > 0) {
            e.stopPropagation();
            suppressClick.current = false;
          }
        }}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>{children}</g>
      </svg>
    </>
  );
}
