"use client";

import { useEffect, useRef, useState } from "react";
import { formatBytes } from "@/lib/format";
import { editPrompt, routeExpectedBytes, type Win } from "@/lib/wins";

interface Props {
  win: Win;
  route: string;
  selected: boolean;
  onSelect: () => void;
}

export function NextWinCard({ win, route, selected, onSelect }: Props) {
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const bytes = routeExpectedBytes(win, route);

  async function copy() {
    let ok = true;
    try {
      await navigator.clipboard.writeText(editPrompt(win));
    } catch {
      ok = false;
    }
    setCopied(ok ? "ok" : "fail");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied("idle"), 1500);
  }

  return (
    <section
      className={selected ? "next-win selected" : "next-win"}
      aria-label="Next safe win"
    >
      <p className="next-win-kicker">Do this next</p>
      <button type="button" className="next-win-main" onClick={onSelect} aria-pressed={selected}>
        <span className="next-win-bytes">{formatBytes(bytes)}</span>
        <span className="badge fix">{win.fixKind}</span>
        <span className="badge safety safe">safe</span>
        <span className="next-win-target">
          {win.edge.importer}
          {win.loc ? `:${win.loc.line}` : ""} → {win.edge.imported}
        </span>
      </button>
      <p className="next-win-summary">{win.edit.summary}</p>
      <div className="next-win-actions">
        <button type="button" className="win-copy" onClick={() => void copy()}>
          {copied === "ok" ? "Copied" : copied === "fail" ? "Copy failed" : "Copy edit"}
        </button>
        {win.edit.verify ? (
          <code className="next-win-verify" title="Suggested verify command">
            {win.edit.verify}
          </code>
        ) : null}
      </div>
    </section>
  );
}
