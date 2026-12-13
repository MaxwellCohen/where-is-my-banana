"use client";

import { useEffect, useMemo, useRef, useState, type UIEvent } from "react";
import type { ImporterRow } from "@/lib/types";
import { formatBytes } from "@/lib/format";
import {
  IMPORTER_OVERSCAN,
  IMPORTER_ROW_HEIGHT,
  IMPORTER_VIRTUALIZE_AFTER,
  virtualRange,
} from "@/lib/virtual-window";
import { CopyPath } from "./CopyPath";
import { DepInfoBadges, ImporterInfoBadges } from "./Badges";

interface Props {
  rows: ImporterRow[];
  /** When this changes (e.g. selected route), reset expand + scroll. Not on every filter keystroke. */
  listKey?: string;
}

function ImporterRowView({
  row,
  expanded,
  onToggle,
}: {
  row: ImporterRow;
  expanded: boolean;
  onToggle: () => void;
}) {
  const hasDeps = (row.topDeps?.length ?? 0) > 0;
  return (
    <li className={expanded ? "expanded" : undefined}>
      <button
        type="button"
        className="importer-row"
        title={row.path}
        aria-expanded={hasDeps ? expanded : undefined}
        onClick={onToggle}
      >
        <span className="importer-name">
          <span className="tree-toggle" aria-hidden>
            {hasDeps ? (expanded ? "▾" : "▸") : "·"}
          </span>
          <span className="importer-label-block">
            <span className="importer-label-line">
              {row.label}
              {row.appFile ? <span className="badge app">app</span> : null}
            </span>
            <ImporterInfoBadges
              badges={row.badges}
              shared={(row.badges?.routes ?? row.routeCount) > 1}
            />
          </span>
        </span>
        <span className="importer-metric">{formatBytes(row.selfBytes)}</span>
        <span className="importer-metric strong">{formatBytes(row.pullBytes)}</span>
        <span className="importer-metric">{row.routeCount}</span>
      </button>
      <CopyPath path={row.path} className="importer-copy" />
      {expanded && hasDeps ? (
        <ul className="dep-list">
          {row.topDeps!.map((dep) => (
            <li key={dep.path} title={dep.path}>
              <span className="dep-main">
                <span className="dep-label">{dep.label}</span>
                <CopyPath path={dep.path} />
                <DepInfoBadges
                  reach={dep.reach}
                  kind={dep.kind}
                  routeCount={dep.routeCount}
                />
              </span>
              <span className="dep-bytes">{formatBytes(dep.bytes)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function ImporterTable({ rows, listKey = "" }: Props) {
  const [open, setOpen] = useState<string | null>(rows[0]?.path ?? null);
  const [scrollTop, setScrollTop] = useState(0);
  const [compact, setCompact] = useState(false);
  const [limit, setLimit] = useState(100);
  const [viewport, setViewport] = useState(600);
  const scroller = useRef<HTMLUListElement>(null);

  useEffect(() => {
    setOpen(rows[0]?.path ?? null);
    setScrollTop(0);
    if (scroller.current) scroller.current.scrollTop = 0;
    // Intentionally keyed by listKey (route/side), not `rows`, so filtering does not collapse the open row.
  }, [listKey]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      setViewport(el.clientHeight || 600);
      setCompact(el.clientWidth <= 39 * parseFloat(getComputedStyle(document.documentElement).fontSize));
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [rows.length, listKey]);

  // Drop a stale expand target when the filtered list no longer contains it.
  useEffect(() => {
    if (open && !rows.some((r) => r.path === open)) setOpen(null);
  }, [rows, open]);

  const openIndex = useMemo(
    () => (open ? rows.findIndex((r) => r.path === open) : -1),
    [rows, open],
  );
  const openHasDeps = openIndex >= 0 && (rows[openIndex]?.topDeps?.length ?? 0) > 0;
  // Expanded rows have variable height; fixed-row windowing would jump. Fall back while open.
  useEffect(() => setLimit(100), [rows]);
  const windowed = !compact && rows.length >= IMPORTER_VIRTUALIZE_AFTER && !openHasDeps;
  const range = windowed
    ? virtualRange(rows.length, scrollTop, viewport, IMPORTER_ROW_HEIGHT, IMPORTER_OVERSCAN, openIndex)
    : { start: 0, end: rows.length, offset: 0, height: 0 };
  const bottomPad = windowed
    ? Math.max(0, range.height - range.offset - (range.end - range.start) * IMPORTER_ROW_HEIGHT)
    : 0;

  if (rows.length === 0) {
    return <p className="empty">No matching files for this filter.</p>;
  }

  function onScroll(e: UIEvent<HTMLUListElement>) {
    setScrollTop(e.currentTarget.scrollTop);
  }

  const slice = windowed ? rows.slice(range.start, range.end) : compact ? rows.slice(0, limit) : rows;

  return (
    <div className="importer-wrap">
      <div className="importer-cols">
        <span>Your file</span>
        <span>Self</span>
        <span>Pulls in</span>
        <span>Routes</span>
      </div>
      <ul
        ref={scroller}
        className="importer-list"
        onScroll={windowed ? onScroll : undefined}
      >
        {windowed && range.offset > 0 ? (
          <li className="importer-spacer" style={{ height: range.offset }} aria-hidden />
        ) : null}
        {slice.map((row) => (
          <ImporterRowView
            key={row.path}
            row={row}
            expanded={open === row.path}
            onToggle={() => setOpen(open === row.path ? null : row.path)}
          />
        ))}
        {compact && limit < rows.length && (
          <li><button className="show-more" type="button" onClick={() => setLimit(limit + 100)}>
            Show {Math.min(100, rows.length - limit)} more files
          </button></li>
        )}
        {windowed && bottomPad > 0 ? (
          <li className="importer-spacer" style={{ height: bottomPad }} aria-hidden />
        ) : null}
      </ul>
    </div>
  );
}
