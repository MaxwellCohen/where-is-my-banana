import type { TreeNode } from "./types";

export function isVendor(n: { path?: string }): boolean {
  return Boolean(n.path?.includes("node_modules/"));
}

export function walkTree<T extends { children: T[] }>(node: T, visit: (n: T) => void): void {
  visit(node);
  for (const child of node.children) walkTree(child, visit);
}

/** Children sorted by subtree size, largest first (does not mutate). */
export function sortedChildren(node: TreeNode): TreeNode[] {
  return [...node.children].sort((a, b) => b.totalBytes - a.totalBytes);
}

/**
 * Nodes to reveal for a file search: every match, plus the ancestors that contain one.
 * `matches` counts the modules themselves, not the ancestors opened to reach them.
 */
export function collectQueryHits(root: TreeNode, query: string): { nodes: Set<TreeNode>; matches: number } {
  const q = query.trim().toLowerCase();
  const nodes = new Set<TreeNode>();
  if (!q) return { nodes, matches: 0 };
  let matches = 0;
  const visit = (node: TreeNode): boolean => {
    const label = node.label.toLowerCase();
    const path = (node.path ?? node.id).toLowerCase();
    const self = label.includes(q) || path.includes(q);
    if (self) matches += 1;
    let found = self;
    for (const child of node.children) if (visit(child)) found = true;
    if (found) nodes.add(node);
    return found;
  };
  visit(root);
  return { nodes, matches };
}
