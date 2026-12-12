// FLIP animation for a grid whose items are rendered by several nested
// components (so Vue's <TransitionGroup> can't see them all). Mark each
// moving element with a stable `data-flip="<key>"`, call capture() just
// before the layout changes, and play() once the DOM has updated: every
// element that moved slides from where it was to where it is now, and new
// ones fade in. Interrupting an animation midway is fine — capture()
// reads each element's on-screen position including any running motion.

const DURATION = 240;
const EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";

export function createFlip(getContainer) {
  let before = null;

  function elements() {
    const root = getContainer();
    return root ? Array.from(root.querySelectorAll("[data-flip]")) : [];
  }

  function capture() {
    before = new Map();
    for (const el of elements()) {
      const r = el.getBoundingClientRect();
      before.set(el.dataset.flip, { left: r.left, top: r.top });
    }
  }

  function play() {
    if (!before) return;
    const prev = before;
    before = null;
    if (typeof Element === "undefined" || !Element.prototype.animate) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    for (const el of elements()) {
      el.getAnimations().forEach((a) => a.cancel());
      const old = prev.get(el.dataset.flip);
      const now = el.getBoundingClientRect();
      if (!old) {
        el.animate(
          [
            { opacity: 0, transform: "scale(0.92)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: DURATION, easing: EASING }
        );
        continue;
      }
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: DURATION,
        easing: EASING,
      });
    }
  }

  return { capture, play };
}
