/** Newest first; equal dates fall back to id so the order is deterministic. */
export function compareNewestFirst(
  left: { date: string; id: string },
  right: { date: string; id: string },
): number {
  return right.date.localeCompare(left.date) || left.id.localeCompare(right.id);
}
