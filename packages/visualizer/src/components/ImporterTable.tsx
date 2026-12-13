"use client";

import { useEffect, useMemo, useState } from "react";
import type { ImporterRow } from "@/lib/types";
import { formatBytes } from "@/lib/format";
import { CopyPath } from "./CopyPath";
import { DepInfoBadges, ImporterInfoBadges } from "./Badges";

interface Props {
  rows: ImporterRow[];
}

export function ImporterTable({ rows }: Props) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"pullBytes" | "selfBytes" | "routeCount">("pullBytes");
  const [limit, setLimit] = useState(100);
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    const match = (file: { label: string; path: string }) =>
      file.label.toLowerCase().includes(term) || file.path.toLowerCase().includes(term);
    return rows.filter((row) => !term || match(row) || row.topDeps?.some(match))
      .sort((a, b) => b[sort] - a[sort]);
  }, [rows, query, sort]);
  const [open, setOpen] = useState<string | null>(matches[0]?.path ?? null);
  useEffect(() => {
    setOpen(matches[0]?.path ?? null);
    setLimit(100);
  }, [matches]);

  return (
    <div className="importer-wrap">
      <div className="filters">
        <input type="search" aria-label="Search files and top dependencies"
          placeholder="Search files and top dependencies" value={query}
          onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Sort files" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="pullBytes">Largest pull first</option>
          <option value="selfBytes">Largest self first</option>
          <option value="routeCount">Most routes</option>
        </select>
        <span className="meta" role="status">{matches.length} of {rows.length} files</span>
      </div>
      {!matches.length ? (
        <p className="empty">No matching files. Try clearing the search or including dependencies.</p>
      ) : <div className="file-grid">
      <div className="importer-cols">
        <span>Your file</span>
        <span>Self</span>
        <span>Pulls in</span>
        <span>Routes</span>
      </div>
      <ul className="importer-list">
        {matches.slice(0, limit).map((row) => {
          const hasDeps = (row.topDeps?.length ?? 0) > 0;
          const expanded = hasDeps && open === row.path;
          return (
            <li key={row.path} className={expanded ? "expanded" : undefined}>
              <button
                type="button"
                className="importer-row"
                title={row.path}
                disabled={!hasDeps}
                aria-expanded={hasDeps ? expanded : undefined}
                onClick={() => setOpen(expanded ? null : row.path)}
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
        })}
        {matches.length > limit && (
          <li><button type="button" className="show-more" onClick={() => setLimit(limit + 100)}>
            Show {Math.min(matches.length - limit, 100)} more files
          </button></li>
        )}
      </ul>
      </div>}
    </div>
  );
}
