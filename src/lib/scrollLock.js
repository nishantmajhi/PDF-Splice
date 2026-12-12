import { onMounted, onUnmounted } from "vue";

// Hides the page's own scrollbar while a dialog or preview is open, so only
// the dialog's scrollbar shows. Counted, so a preview opened on top of
// another dialog doesn't unlock the page when it closes.
let locks = 0;
let previousOverflow = "";

export function lockPageScroll() {
  if (locks === 0) {
    previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
  }
  locks += 1;
}

export function unlockPageScroll() {
  if (locks === 0) return;
  locks -= 1;
  if (locks === 0) document.documentElement.style.overflow = previousOverflow;
}

// For a dialog component: locks on mount, unlocks on unmount.
export function usePageScrollLock() {
  onMounted(lockPageScroll);
  onUnmounted(unlockPageScroll);
}
