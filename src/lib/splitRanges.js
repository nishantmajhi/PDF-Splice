// Pure helpers for the Split page's two modes:
//  - Cuts mode stores a Set of gap indexes (a cut after page N is gap N)
//    plus the binned pages.
//  - Ranges mode stores lettered { start, end } ranges, kept in page order
//    and never overlapping, but allowed to leave pages out. Pages outside
//    every range are not exported.
// All page numbers are 1-indexed.

// Cuts always describe a partition of the document, so this never fails.
export function cutsToRanges(cuts, pageCount) {
  if (pageCount === 0) return [];
  const sorted = Array.from(cuts).sort((a, b) => a - b);
  const boundaries = [0, ...sorted, pageCount];
  const out = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    out.push({ start: boundaries[i] + 1, end: boundaries[i + 1] });
  }
  return out;
}

// --- Switching between modes --------------------------------------------
// A page outside every range and a binned page both mean "not exported",
// so the switch swaps one for the other and the export stays the same.

// Cuts mode -> Ranges mode. A section whose pages are all binned becomes a
// gap, and those pages leave the bin (being outside a range already leaves
// them out). Every other section becomes a range.
export function toRangesMode(cuts, excludedPages, pageCount) {
  const ranges = [];
  const excluded = new Set(excludedPages);
  for (const r of cutsToRanges(cuts, pageCount)) {
    let allBinned = true;
    for (let p = r.start; p <= r.end; p++) {
      if (!excludedPages.has(p)) allBinned = false;
    }
    if (allBinned) {
      for (let p = r.start; p <= r.end; p++) excluded.delete(p);
    } else {
      ranges.push(r);
    }
  }
  return { ranges, excludedPages: excluded };
}

// Ranges mode -> Cuts mode. Every range and every gap becomes its own
// section, and the pages in gaps are binned.
export function toCutsMode(ranges, excludedPages, pageCount) {
  const cuts = new Set();
  const excluded = new Set(excludedPages);
  for (const r of ranges) {
    if (r.start > 1) cuts.add(r.start - 1);
    if (r.end < pageCount) cuts.add(r.end);
  }
  for (const p of pagesOutsideRanges(ranges, pageCount)) excluded.add(p);
  return { cuts, excludedPages: excluded };
}

export function pagesOutsideRanges(ranges, pageCount) {
  const inside = new Set();
  for (const r of ranges) for (let p = r.start; p <= r.end; p++) inside.add(p);
  const out = [];
  for (let p = 1; p <= pageCount; p++) if (!inside.has(p)) out.push(p);
  return out;
}

// Pages the export leaves out: binned, outside every range, or both. A
// page is both when a range shrinks off a page that was binned, so it is
// counted once.
export function pagesLeftOut(ranges, excludedPages, pageCount) {
  const out = new Set(excludedPages);
  for (const p of pagesOutsideRanges(ranges, pageCount)) out.add(p);
  return Array.from(out).sort((a, b) => a - b);
}

// --- Editing ranges ------------------------------------------------------

// Range labels: a, b, … z, aa, ab, …
export function rangeLabel(index) {
  let n = index + 1;
  let label = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(97 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

// Allowed values for a range's from/to box: it can grow into a gap but
// never past its neighbour, and never shrink below one page.
export function startBounds(ranges, index) {
  const prev = ranges[index - 1];
  return { min: prev ? prev.end + 1 : 1, max: ranges[index].end };
}
export function endBounds(ranges, index, pageCount) {
  const next = ranges[index + 1];
  return { min: ranges[index].start, max: next ? next.start - 1 : pageCount };
}

function clampTo(value, { min, max }) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return null;
  return Math.min(Math.max(n, min), max);
}

function withRange(ranges, index, range) {
  const next = ranges.slice();
  next[index] = range;
  return next;
}

export function setRangeStart(ranges, index, value) {
  const start = clampTo(value, startBounds(ranges, index));
  if (start === null) return ranges.slice();
  return withRange(ranges, index, { start, end: ranges[index].end });
}

export function setRangeEnd(ranges, index, value, pageCount) {
  const end = clampTo(value, endBounds(ranges, index, pageCount));
  if (end === null) return ranges.slice();
  return withRange(ranges, index, { start: ranges[index].start, end });
}

// "Add range": fills the first gap (from where it starts to where the next
// range begins). With no gap left, it splits the last page off the
// selected range, or else off the last range with two or more pages.
// Returns null when every page is already its own range.
export function addRange(ranges, pageCount, selectedIndex = -1) {
  let prevEnd = 0;
  for (let i = 0; i <= ranges.length; i++) {
    const nextStart = i < ranges.length ? ranges[i].start : pageCount + 1;
    if (nextStart > prevEnd + 1) {
      const next = ranges.slice();
      next.splice(i, 0, { start: prevEnd + 1, end: nextStart - 1 });
      return { ranges: next, index: i };
    }
    if (i < ranges.length) prevEnd = ranges[i].end;
  }

  const roomy = (r) => r && r.end > r.start;
  let target = roomy(ranges[selectedIndex]) ? selectedIndex : -1;
  for (let i = ranges.length - 1; target < 0 && i >= 0; i--) {
    if (roomy(ranges[i])) target = i;
  }
  if (target < 0) return null;
  const { start, end } = ranges[target];
  const next = ranges.slice();
  next.splice(target, 1, { start, end: end - 1 }, { start: end, end });
  return { ranges: next, index: target + 1 };
}

// Removing a range leaves a gap: its pages are no longer exported.
export function removeRange(ranges, index) {
  return ranges.filter((_, i) => i !== index);
}

// --- Display helpers -----------------------------------------------------

// A range typed "from 5 to 2" means pages 2–5.
export function normalizeRange({ start, end }) {
  return start <= end ? { start, end } : { start: end, end: start };
}

// Pages of a range that will actually be exported, and the ones the bin
// removed from it.
export function rangePages(range, excludedPages) {
  const { start, end } = normalizeRange(range);
  const kept = [];
  const skipped = [];
  for (let p = start; p <= end; p++) {
    (excludedPages.has(p) ? skipped : kept).push(p);
  }
  return { kept, skipped };
}

// Compact page list for summaries: [3, 4, 5, 8] -> "3–5, 8".
export function formatPageList(pages) {
  const parts = [];
  let i = 0;
  while (i < pages.length) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    parts.push(j === i ? `${pages[i]}` : `${pages[i]}–${pages[j]}`);
    i = j + 1;
  }
  return parts.join(", ");
}

// Gives repeated file names a " (2)", " (3)"… suffix so ZIP entries don't
// overwrite each other.
export function uniqueNames(names) {
  const seen = new Map();
  return names.map((name) => {
    const count = (seen.get(name) || 0) + 1;
    seen.set(name, count);
    if (count === 1) return name;
    const dot = name.lastIndexOf(".");
    return dot > 0 ? `${name.slice(0, dot)} (${count})${name.slice(dot)}` : `${name} (${count})`;
  });
}
