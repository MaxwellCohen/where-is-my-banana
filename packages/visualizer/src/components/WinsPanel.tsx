"use client";

import { writeClipboard } from "@/lib/clipboard";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatBytes } from "@/lib/format";
import { editPrompt, type Win } from "@/lib/wins";

interface Props {
  wins: Win[];
  route?: string;
  droppedWins?: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

export function WinsPanel({
  wins,
  route,
  droppedWins = 0,
  selectedId,
  onSelect,
}: Props) {
  const [query, setQuery] = useState("");
  const [safety, setSafety] = useState("all");
  const filtered = useMemo(() => {
    if (route !== undefined) return wins;
    const term = query.trim().toLowerCase();
    return wins.filter((w) =>
      (safety === "all" || w.safety === safety) &&
      (!term || [w.edge.importer, w.edge.imported, w.edge.packageName, w.fixKind,
        w.edit.summary, ...Object.keys(w.routes)].some((value) => value?.toLowerCase().includes(term)))
    ).sort((a, b) => b.totalSavedBytes - a.totalSavedBytes);
  }, [wins, route, query, safety]);
  const [copied, setCopied] = useState<{ id: string; ok: boolean } | null>(
    null,
  );
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy(w: Win) {
    const ok = await writeClipboard(editPrompt(w));
    setCopied({ id: w.id, ok });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 1500);
  }

  const warning =
    droppedWins > 0 ? (
      <p className="empty" role="alert">
        {droppedWins} win{droppedWins === 1 ? "" : "s"} in this file could not
        be loaded (unsupported or malformed format; the file may come from a
        different wimb version).
      </p>
    ) : null;

  if (wins.length === 0)
    return (
      <>
        {warning}
        <p className="empty">No wins for this view.</p>
      </>
    );

  return (
    <>
      {warning}
      {route === undefined && (
        <div className="filters">
          <input type="search" aria-label="Search wins" placeholder="Search routes, packages, files or fixes"
            value={query} onChange={(e) => setQuery(e.target.value)} />
          <select aria-label="Filter wins by safety" value={safety} onChange={(e) => setSafety(e.target.value)}>
            <option value="all">All wins</option>
            <option value="safe">Safe only</option>
            <option value="needs-review">Needs review</option>
          </select>
          <span className="meta" role="status">{filtered.length} of {wins.length} wins</span>
        </div>
      )}
      {!filtered.length && <p className="empty">No wins match these filters.</p>}
      <ul className="wins-list">
        {filtered.map((w) => {
          const active = w.id === selectedId;
          const routes = Object.keys(w.routes);
          return (
            <li key={w.id} className={active ? "win active" : "win"}>
              <button
                type="button"
                className="win-head"
                aria-label={`${w.edit.summary} · ${formatBytes(route === undefined ? w.totalSavedBytes : w.routes[route])} · ${w.safety}`}
                aria-expanded={active}
                onClick={() => onSelect(active ? null : w.id)}
              >
                <span className="win-bytes">
                  {formatBytes(route === undefined ? w.totalSavedBytes : w.routes[route])}
                </span>
                <span className="badge fix">{w.fixKind}</span>
                <span
                  className={`badge safety ${w.safety === "safe" ? "safe" : "review"}`}
                  title={
                    w.safetyReasons.length
                      ? w.safetyReasons.join(", ")
                      : w.safety
                  }
                >
                  {w.safety}
                </span>
              </button>
              <div className="win-loc">
                {w.edge.importer}
                {w.loc ? `:${w.loc.line}` : ""} → {w.edge.imported}
              </div>
              <div className="win-routes" title={routes.join(", ")}>
                {routes.length} route{routes.length === 1 ? "" : "s"}:{" "}
                {routes.slice(0, 3).join(", ")}
                {routes.length > 3 ? "…" : ""}
              </div>
              <button
                type="button"
                className="win-copy"
                aria-label={`Copy edit for ${w.edge.importer}`}
                onClick={() => void copy(w)}
              >
                {copied?.id === w.id
                  ? copied.ok
                    ? "Copied"
                    : "Copy failed"
                  : "Copy edit"}
              </button>
              {active ? (
                <>
                  <p>{w.edit.summary}</p>
                  {w.safetyReasons.map((reason, i) => <p key={i}>{reason}</p>)}
                  <ol className="win-chain">
                  {w.chain.map((c, i) => (
                    <li key={`${i}:${c}`}>{c}</li>
                  ))}
                  </ol>
                  <ol>{w.edit.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
                  {w.edit.verify && <p>Verify with {w.edit.verify}</p>}
                </>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
