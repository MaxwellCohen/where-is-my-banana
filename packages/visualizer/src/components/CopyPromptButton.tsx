"use client";

import { writeClipboard } from "@/lib/clipboard";
import { useEffect, useRef, useState } from "react";
import { buildAgentPrompt } from "@/lib/agent-prompt";

export function CopyPromptButton() {
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [origin, setOrigin] = useState("https://wimb-visualizer.vercel.app");
  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function onCopy() {
    const text = buildAgentPrompt(origin);
    const ok = await writeClipboard(text);
    setCopied(ok ? "ok" : "fail");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 2000);
  }

  return (
    <>
      <button type="button" className="copy-prompt-btn" onClick={() => void onCopy()}>
        {copied === "ok" ? "Copied!" : copied === "fail" ? "Copy failed" : "Copy prompt"}
      </button>
      <details className="prompt-preview">
        <summary>View prompt</summary>
        <pre className="prompt-text">{buildAgentPrompt(origin)}</pre>
      </details>
    </>
  );
}
