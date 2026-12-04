import type { RouteSummary, TreeNode } from "./types";
import { walkTree } from "./tree-utils";
import { pathsMatch } from "./wins";

/** Whether this route tree contains the module path (shared-hotspot jump target). */
export function treeHasModule(root: TreeNode | undefined, path: string): boolean {
  if (!root || !path) return false;
  let found = false;
  walkTree(root, (n) => {
    if (!found && n.path && pathsMatch(n.path, path)) found = true;
  });
  return found;
}

/** Prefer the current route when it has the module; otherwise the first route that does. */
export function routeForModule(
  path: string,
  selected: string,
  routes: RouteSummary[],
  trees: Record<string, TreeNode>,
): string {
  if (treeHasModule(trees[selected], path)) return selected;
  for (const r of routes) {
    if (treeHasModule(trees[r.route], path)) return r.route;
  }
  return selected;
}
