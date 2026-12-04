import { packageNameFromPath } from "@wimb/graph-v1";
import type { TreeNode } from "./types";
import { isVendor, walkTree } from "./tree-utils";

export interface PackageRow {
  package: string;
  /** Compressed bytes in the largest route's first-load. */
  bytes: number;
  /** Share of that route's first-load JS, 0..100. */
  pct: number;
  routes: number;
  /** First-party file that pulls the package in (most bytes), when known. */
  topImporter: string | null;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Parse optional `packages[]` from a wins.json (tolerates partial / older rows). */
export function parsePackageRows(raw: unknown, limit = 25): PackageRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: PackageRow[] = [];
  for (const item of raw) {
    if (!isObj(item) || typeof item.package !== "string" || !item.package) continue;
    if (!isNum(item.bytes) || item.bytes < 0) continue;
    const pct = isNum(item.pct) ? item.pct : 0;
    const routes = isNum(item.routes) ? Math.max(0, Math.floor(item.routes)) : 0;
    const topImporter = typeof item.topImporter === "string" ? item.topImporter : null;
    rows.push({ package: item.package, bytes: item.bytes, pct, routes, topImporter });
  }
  return rows
    .sort((a, b) => b.bytes - a.bytes || a.package.localeCompare(b.package))
    .slice(0, Math.max(0, limit));
}

/**
 * Aggregate node_modules packages from route trees when wins.json has no packages table.
 * Uses selfBytes per module; shared/truncated nodes still contribute their self bytes.
 */
export function packagesFromTrees(
  routes: { route: string; totalBytes: number }[],
  trees: Record<string, TreeNode>,
  limit = 25,
): PackageRow[] {
  const agg = new Map<
    string,
    { bytes: number; pct: number; routes: number; importers: Map<string, number> }
  >();

  for (const r of routes) {
    const root = trees[r.route];
    if (!root) continue;
    const perPkg = new Map<string, { bytes: number; importers: Map<string, number> }>();
    const ancestors: TreeNode[] = [];
    const visit = (node: TreeNode) => {
      const pkg = node.path ? packageNameFromPath(node.path) : null;
      if (pkg && node.selfBytes > 0) {
        let e = perPkg.get(pkg);
        if (!e) perPkg.set(pkg, (e = { bytes: 0, importers: new Map() }));
        e.bytes += node.selfBytes;
        let importer: string | null = null;
        for (let i = ancestors.length - 1; i >= 0; i--) {
          const a = ancestors[i];
          if (!a.path || isVendor(a)) continue;
          importer = a.path;
          break;
        }
        if (importer) e.importers.set(importer, (e.importers.get(importer) ?? 0) + node.selfBytes);
      }
      ancestors.push(node);
      for (const child of node.children) visit(child);
      ancestors.pop();
    };
    visit(root);

    for (const [pkg, e] of perPkg) {
      let a = agg.get(pkg);
      if (!a) agg.set(pkg, (a = { bytes: 0, pct: 0, routes: 0, importers: new Map() }));
      a.routes++;
      if (e.bytes > a.bytes) {
        a.bytes = e.bytes;
        a.pct = r.totalBytes > 0 ? (e.bytes / r.totalBytes) * 100 : 0;
      }
      for (const [f, b] of e.importers) a.importers.set(f, (a.importers.get(f) ?? 0) + b);
    }
  }

  return [...agg.entries()]
    .map(([pkg, a]): PackageRow => ({
      package: pkg,
      bytes: a.bytes,
      pct: Math.round(a.pct * 10) / 10,
      routes: a.routes,
      topImporter:
        [...a.importers.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0] ??
        null,
    }))
    .sort((a, b) => b.bytes - a.bytes || a.package.localeCompare(b.package))
    .slice(0, Math.max(0, limit));
}

/** Prefer the wins report table; otherwise derive from the loaded forest. */
export function resolvePackages(
  fromWins: PackageRow[] | undefined,
  routes: { route: string; totalBytes: number }[],
  trees: Record<string, TreeNode>,
  limit = 25,
): PackageRow[] {
  if (fromWins && fromWins.length > 0) return fromWins.slice(0, limit);
  return packagesFromTrees(routes, trees, limit);
}

/** Count packages under a tree (for tests / badges). */
export function countPackagesInTree(root: TreeNode): number {
  const names = new Set<string>();
  walkTree(root, (n) => {
    const pkg = n.path ? packageNameFromPath(n.path) : null;
    if (pkg) names.add(pkg);
  });
  return names.size;
}
