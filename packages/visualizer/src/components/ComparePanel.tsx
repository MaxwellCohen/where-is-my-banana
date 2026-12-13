"use client";

import { formatBytes } from "@/lib/format";
import { routesByImpact, type WinsComparison } from "@/lib/compare-wins";
import type { Win } from "@/lib/wins";

interface Props {
  comparison: WinsComparison;
  onSelectWin?: (win: Win) => void;
  onSelectRoute?: (route: string) => void;
  onClear: () => void;
}

function signedBytes(n: number): string {
  const abs = formatBytes(Math.abs(n));
  if (n === 0) return abs;
  return `${n < 0 ? "−" : "+"}${abs}`;
}

function WinRow({
  w,
  onSelectWin,
}: {
  w: Win;
  onSelectWin?: (win: Win) => void;
}) {
  const label = `${w.fixKind} ${w.edge.imported}`;
  if (!onSelectWin) {
    return (
      <li>
        <span className="badge fix">{w.fixKind}</span> {w.edge.imported}
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        className="compare-win-btn"
        onClick={() => onSelectWin(w)}
        aria-label={`Show ${label}`}
      >
        <span className="badge fix">{w.fixKind}</span> {w.edge.imported}
      </button>
    </li>
  );
}

export function ComparePanel({ comparison, onSelectWin, onSelectRoute, onClear }: Props) {
  const improved = comparison.routes.filter((r) => r.delta < 0).length;
  const regressed = comparison.routes.filter((r) => r.delta > 0).length;
  const movers = routesByImpact(comparison, 6);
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
      {movers.length > 0 ? (
        <>
          <h3 className="compare-sub">Biggest route movers</h3>
          <ul className="compare-wins">
            {movers.map((r) => (
              <li key={r.route}>
                {onSelectRoute ? (
                  <button
                    type="button"
                    className="compare-win-btn"
                    onClick={() => onSelectRoute(r.route)}
                    aria-label={`Select route ${r.route}, ${signedBytes(r.delta)}`}
                  >
                    <span className="compare-route-name">{r.route}</span>
                    <span
                      className={
                        r.delta < 0 ? "route-delta down" : r.delta > 0 ? "route-delta up" : "route-delta"
                      }
                    >
                      {signedBytes(r.delta)}
                    </span>
                  </button>
                ) : (
                  <>
                    <span className="compare-route-name">{r.route}</span>{" "}
                    <span
                      className={
                        r.delta < 0 ? "route-delta down" : r.delta > 0 ? "route-delta up" : "route-delta"
                      }
                    >
                      {signedBytes(r.delta)}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {comparison.resolved.length > 0 ? (
        <>
          <h3 className="compare-sub">Resolved wins</h3>
          <ul className="compare-wins">
            {comparison.resolved.slice(0, 8).map((w) => (
              <WinRow key={w.id} w={w} onSelectWin={onSelectWin} />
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
              <WinRow key={w.id} w={w} onSelectWin={onSelectWin} />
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
