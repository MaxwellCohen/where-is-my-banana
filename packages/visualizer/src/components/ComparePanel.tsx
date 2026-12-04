"use client";

import { formatBytes } from "@/lib/format";
import type { WinsComparison } from "@/lib/compare-wins";

interface Props {
  comparison: WinsComparison;
  onSelectResolved?: (id: string) => void;
  onClear: () => void;
}

function signedBytes(n: number): string {
  const abs = formatBytes(Math.abs(n));
  if (n === 0) return abs;
  return `${n < 0 ? "−" : "+"}${abs}`;
}

export function ComparePanel({ comparison, onClear }: Props) {
  const improved = comparison.routes.filter((r) => r.delta < 0).length;
  const regressed = comparison.routes.filter((r) => r.delta > 0).length;
  return (
    <section className="compare-panel" aria-label="Comparison with previous wins">
      <div className="compare-head">
        <h2>Vs previous</h2>
        <button type="button" className="compare-clear" onClick={onClear} aria-label="Clear previous wins comparison">
          Clear
        </button>
      </div>
      <p className="compare-summary" role="status">
        First-load {signedBytes(comparison.totalDelta)}
        {" · "}
        {comparison.resolved.length} resolved
        {" · "}
        {comparison.introduced.length} new
        {improved || regressed
          ? ` · ${improved} route${improved === 1 ? "" : "s"} smaller, ${regressed} larger`
          : ""}
      </p>
      {comparison.resolved.length > 0 ? (
        <>
          <h3 className="compare-sub">Resolved wins</h3>
          <ul className="compare-wins">
            {comparison.resolved.slice(0, 8).map((w) => (
              <li key={w.id}>
                <span className="badge fix">{w.fixKind}</span> {w.edge.imported}
              </li>
            ))}
            {comparison.resolved.length > 8 ? (
              <li className="compare-more">+{comparison.resolved.length - 8} more</li>
            ) : null}
          </ul>
        </>
      ) : (
        <p className="empty">No wins resolved since the previous report.</p>
      )}
      {comparison.introduced.length > 0 ? (
        <>
          <h3 className="compare-sub">New wins</h3>
          <ul className="compare-wins">
            {comparison.introduced.slice(0, 5).map((w) => (
              <li key={w.id}>
                <span className="badge fix">{w.fixKind}</span> {w.edge.imported}
              </li>
            ))}
            {comparison.introduced.length > 5 ? (
              <li className="compare-more">+{comparison.introduced.length - 5} more</li>
            ) : null}
          </ul>
        </>
      ) : null}
    </section>
  );
}
