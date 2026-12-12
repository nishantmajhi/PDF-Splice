// Moving a queued insert anywhere on the Splice grid, including into a
// different gap. Works on the page's `inserts` map:
//   { [gapIndex]: Array<item> }, gapIndex N meaning "after master page N".
// Every function returns a new map and never mutates its input; gaps left
// empty are removed from the map, matching how the page stores them.

function withList(inserts, gapIndex, list) {
  const next = { ...inserts };
  if (list.length) next[gapIndex] = list;
  else delete next[gapIndex];
  return next;
}

// Takes the item out. Returns { inserts, item, gapIndex, index }, or null
// when no item has that id.
export function takeInsert(inserts, id) {
  for (const [key, list] of Object.entries(inserts)) {
    const index = list.findIndex((item) => item.id === id);
    if (index !== -1) {
      const rest = list.filter((_, i) => i !== index);
      return { inserts: withList(inserts, Number(key), rest), item: list[index], gapIndex: Number(key), index };
    }
  }
  return null;
}

// Puts an item at position `index` of gap `gapIndex` (clamped to the
// list's length).
export function placeInsert(inserts, item, gapIndex, index) {
  const list = inserts[gapIndex] || [];
  const at = Math.max(0, Math.min(index, list.length));
  return withList(inserts, gapIndex, [...list.slice(0, at), item, ...list.slice(at)]);
}

// Moves an item to position `index` of gap `gapIndex`, where `index`
// counts the items already in that gap with the moved one taken out.
export function moveInsert(inserts, id, gapIndex, index) {
  const taken = takeInsert(inserts, id);
  if (!taken) return inserts;
  return placeInsert(taken.inserts, taken.item, gapIndex, index);
}
