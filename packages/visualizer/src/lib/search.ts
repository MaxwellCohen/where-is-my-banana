/** Case-insensitive substring match. An empty query matches everything. */
export function includesQuery(value: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  return q.length === 0 || value.toLowerCase().includes(q);
}

/** A file row matches when its label or path contains the query. */
export function fileMatches(label: string, path: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return label.toLowerCase().includes(q) || path.toLowerCase().includes(q);
}
