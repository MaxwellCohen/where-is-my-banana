"use client";

import { useEffect, useRef, useState } from "react";
import { writeClipboard } from "@/lib/clipboard";

/** Small click-to-copy button for a file path. */
export function CopyPath({ path, className }: { path: string; className?: string }) {
  const [state, setState] = useState<"ok" | "fail" | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function onCopy(e: React.MouseEvent) {
    e.stopPropagation();
    setState((await writeClipboard(path)) ? "ok" : "fail");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState(null), 1500);
  }

  return (
    <button
      type="button"
      className={`copy-path${className ? ` ${className}` : ""}`}
      title={state === "ok" ? "Copied!" : state === "fail" ? "Copy failed" : `Copy ${path}`}
      aria-label={state === "ok" ? `Copied ${path}` : state === "fail" ? `Copy failed for ${path}` : `Copy path ${path}`}
      aria-live="polite"
      onClick={(e) => void onCopy(e)}
    >
      {state === "ok" ? "✓" : state === "fail" ? "✗" : "⧉"}
    </button>
  );
}
