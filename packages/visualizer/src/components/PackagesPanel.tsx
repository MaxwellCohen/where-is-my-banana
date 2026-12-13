"use client";

import { formatBytes } from "@/lib/format";
import type { PackageRow } from "@/lib/packages";

interface Props {
  packages: PackageRow[];
  onSelectPackage: (pkg: PackageRow) => void;
}

export function PackagesPanel({ packages, onSelectPackage }: Props) {
  if (packages.length === 0) {
    return <p className="empty">No node_modules packages in this view.</p>;
  }
  return (
    <ul className="packages-list" aria-label="Packages in client first-load">
      {packages.map((p) => (
        <li key={p.package}>
          <button
            type="button"
            className="package-jump"
            title={p.topImporter ? `Pulled in by ${p.topImporter}` : p.package}
            aria-label={`Show package ${p.package} (${formatBytes(p.bytes)})`}
            onClick={() => onSelectPackage(p)}
          >
            <span className="package-name">{p.package}</span>
            <span className="package-meta">
              {formatBytes(p.bytes)}
              {p.pct > 0 ? ` · ${p.pct.toFixed(1)}%` : ""}
              {p.routes > 0 ? ` · ${p.routes} route${p.routes === 1 ? "" : "s"}` : ""}
            </span>
            {p.topImporter ? <span className="package-importer">{p.topImporter}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}
