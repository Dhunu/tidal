/**
 * Where a dropped ticket goes between its neighbours in a column. `renumber` means the gap between
 * the neighbours has no room left, so the whole column needs fresh positions.
 */
export function positionBetween(
  prev: number | undefined,
  next: number | undefined,
): { position: number; renumber: boolean } {
  let position: number;
  if (prev === undefined && next === undefined) position = 0;
  else if (prev === undefined) position = next! - 1;
  else if (next === undefined) position = prev + 1;
  else position = (prev + next) / 2;
  // shortcut: midpoints run out of float precision after ~50 drops into one gap; renumbering handles it.
  const fits =
    (prev === undefined || position > prev) && (next === undefined || position < next);
  return { position, renumber: !fits };
}
