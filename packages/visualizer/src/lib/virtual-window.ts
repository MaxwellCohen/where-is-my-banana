/** Inclusive-exclusive row range for a fixed-height virtual list. */
export function virtualRange(
  length: number,
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  overscan: number,
  forceIndex = -1,
): { start: number; end: number; offset: number; height: number } {
  const height = Math.max(0, length) * rowHeight;
  if (length <= 0 || rowHeight <= 0) return { start: 0, end: 0, offset: 0, height: 0 };
  const top = Math.max(0, scrollTop);
  const view = Math.max(0, viewportHeight);
  let start = Math.max(0, Math.floor(top / rowHeight) - overscan);
  let end = Math.min(length, Math.ceil((top + view) / rowHeight) + overscan);
  if (forceIndex >= 0 && forceIndex < length) {
    start = Math.min(start, forceIndex);
    end = Math.max(end, forceIndex + 1);
  }
  return { start, end, offset: start * rowHeight, height };
}

/** Lists longer than this use a windowed renderer. */
export const IMPORTER_VIRTUALIZE_AFTER = 80;
export const IMPORTER_ROW_HEIGHT = 44;
export const IMPORTER_OVERSCAN = 8;
