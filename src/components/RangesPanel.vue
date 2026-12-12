<script setup>
import { computed, nextTick, ref } from "vue";
import { PlusIcon, XIcon } from "@/components/icons";
import {
  addRange,
  endBounds,
  formatPageList,
  rangeLabel,
  rangePages,
  removeRange,
  setRangeEnd,
  setRangeStart,
  startBounds,
} from "@/lib/splitRanges";

// The Split page's "Ranges" mode panel: lettered from/to ranges, kept in
// page order and never overlapping, but free to leave pages out (those
// pages aren't exported). It owns no state: every change is emitted as a
// new ranges array.
const props = defineProps({
  ranges: { type: Array, required: true }, // [{ start, end }]
  pageCount: { type: Number, required: true },
  excludedPages: { type: Set, required: true },
  selectedIndex: { type: Number, default: -1 },
});
const emit = defineEmits(["update:ranges", "select"]);
const listEl = ref(null);

const canAdd = computed(() => addRange(props.ranges, props.pageCount, props.selectedIndex) !== null);

function onNumberChange(index, which, event) {
  const next =
    which === "start"
      ? setRangeStart(props.ranges, index, event.target.value)
      : setRangeEnd(props.ranges, index, event.target.value, props.pageCount);
  emit("update:ranges", next);
  // Re-sync the box when clamping left the stored value unchanged (typing
  // 99 into a box that already held its highest allowed page).
  event.target.value = next[index][which];
}

function onAdd() {
  const result = addRange(props.ranges, props.pageCount, props.selectedIndex);
  if (!result) return;
  emit("update:ranges", result.ranges);
  emit("select", result.index);
  // The list is right-aligned next to the Add button, so a new range
  // pushes the others left. Once they overflow, scroll so the new one is
  // in view.
  nextTick(() => {
    const list = listEl.value?.$el ?? listEl.value;
    list?.children[result.index]?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  });
}

function onRemove(index) {
  emit("update:ranges", removeRange(props.ranges, index));
  if (props.selectedIndex === index) emit("select", -1);
  else if (props.selectedIndex > index) emit("select", props.selectedIndex - 1);
}

function toggleSelect(index) {
  emit("select", props.selectedIndex === index ? -1 : index);
}

// Only shown when the bin changed something; a plain page count is left
// out to keep the list short.
function summary(range) {
  const { kept, skipped } = rangePages(range, props.excludedPages);
  if (kept.length === 0) return { text: "Every page is excluded, so no file", empty: true };
  if (skipped.length === 0) return null;
  return { text: `${kept.length} page${kept.length === 1 ? "" : "s"} · skips ${formatPageList(skipped)}`, empty: false };
}
</script>

<template>
  <aside class="ranges-panel" aria-label="Page ranges">
    <TransitionGroup ref="listEl" tag="ol" name="range" class="range-list">
      <li
        v-for="(range, i) in ranges"
        :key="i"
        class="range-card"
        :class="{ selected: selectedIndex === i }"
        @click="toggleSelect(i)"
      >
        <!-- One line: from, to, any "skips…" note, then ×. No letter: the
             selected range shows as a red border on its thumbnails. -->
        <div class="range-fields" @click.stop>
          <label class="range-field">
            <span>from</span>
            <input
              type="number"
              :min="startBounds(ranges, i).min"
              :max="startBounds(ranges, i).max"
              :value="range.start"
              @change="onNumberChange(i, 'start', $event)"
              @focus="emit('select', i)"
            />
          </label>
          <label class="range-field">
            <span>to</span>
            <input
              type="number"
              :min="endBounds(ranges, i, pageCount).min"
              :max="endBounds(ranges, i, pageCount).max"
              :value="range.end"
              @change="onNumberChange(i, 'end', $event)"
              @focus="emit('select', i)"
            />
          </label>
        </div>

        <span
          v-if="summary(range)"
          class="range-summary"
          :class="{ empty: summary(range).empty }"
          :title="summary(range).text"
          >{{ summary(range).text }}</span
        >

        <!-- Always rendered, just hidden while there's only one range, so a
             card never changes width when a second range is added. (If it
             grew, the slide-left animation would briefly push it past the
             list's right edge and flash a scrollbar.) -->
        <button
          type="button"
          class="range-remove"
          :class="{ 'is-hidden': ranges.length <= 1 }"
          :disabled="ranges.length <= 1"
          :aria-hidden="ranges.length <= 1 ? 'true' : undefined"
          :tabindex="ranges.length <= 1 ? -1 : undefined"
          :aria-label="`Remove range ${rangeLabel(i)}`"
          @click.stop="onRemove(i)"
        >
          <XIcon :size="14" />
        </button>
      </li>
    </TransitionGroup>

    <div class="ranges-footer">
      <button
        type="button"
        class="range-add"
        :disabled="!canAdd"
        :title="canAdd ? '' : 'Every page is already in its own range'"
        @click="onAdd"
      >
        <PlusIcon :size="12" />
        Add range
      </button>
    </div>
  </aside>
</template>
