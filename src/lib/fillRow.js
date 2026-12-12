import { onBeforeUnmount, watch } from "vue";

// Sizes page thumbnails so each full row of a wrapping `.grid` spans the
// grid's whole width, leaving no empty strip at the right edge.
//
// The thumbnail size in CSS (`--thumb-w` / `--thumb-h` on :root) is the
// minimum: we fit as many thumbnails per row as that size allows, then
// grow them evenly to soak up what's left. The result is written back as
// `--thumb-w` / `--thumb-h` on the grid itself, so everything inside that
// already sizes from those variables (cards, cut points) follows along.
//
// `getSpacer()` returns the width of anything that sits after every
// thumbnail in the row (e.g. a cut button), or 0 when there is none; each
// spacer adds one more column gap.
export function useFillRow(gridRef, getSpacer = () => 0) {
  let observer = null;

  function update() {
    const grid = gridRef.value;
    if (!grid) return;
    const rootStyle = getComputedStyle(document.documentElement);
    const baseW = parseFloat(rootStyle.getPropertyValue("--thumb-w"));
    const baseH = parseFloat(rootStyle.getPropertyValue("--thumb-h"));
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    const width = grid.clientWidth;
    if (!baseW || !baseH || !width) return;

    const spacer = getSpacer();
    // Width one thumbnail takes in a row, counting the gap after it and,
    // when there is a spacer, the spacer plus its own gap.
    const unit = (w) => w + gap + (spacer ? spacer + gap : 0);
    const perRow = Math.max(1, Math.floor((width + gap) / unit(baseW)));
    let thumbW = (width + gap) / perRow - (unit(0));
    // Round down to the browser's 1/64px layout unit so rounding never
    // pushes the last item of a row onto the next line.
    thumbW = Math.max(baseW, Math.floor(thumbW * 64) / 64);
    const thumbH = Math.round(((thumbW * baseH) / baseW) * 64) / 64;

    grid.style.setProperty("--thumb-w", `${thumbW}px`);
    grid.style.setProperty("--thumb-h", `${thumbH}px`);
  }

  // Where ResizeObserver is missing (old browsers, jsdom in tests), window
  // resizes are the next best signal.
  const canObserve = typeof ResizeObserver !== "undefined";
  if (!canObserve && typeof window !== "undefined") window.addEventListener("resize", update);

  watch(
    gridRef,
    (grid, oldGrid) => {
      if (oldGrid && observer) observer.unobserve(oldGrid);
      if (!grid) return;
      if (canObserve) {
        observer ??= new ResizeObserver(update);
        observer.observe(grid);
      }
      update();
    },
    { flush: "post" },
  );

  onBeforeUnmount(() => {
    observer?.disconnect();
    if (!canObserve && typeof window !== "undefined") window.removeEventListener("resize", update);
  });

  return { update };
}
