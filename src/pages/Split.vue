<script setup>
import { ref, shallowRef, computed, watch } from "vue";
import NavBar from "@/components/NavBar.vue";
import PageThumbnail from "@/components/PageThumbnail.vue";
import RemoveBadge from "@/components/RemoveBadge.vue";
import CutPoint from "@/components/CutPoint.vue";
import RangesPanel from "@/components/RangesPanel.vue";
import UploadShell from "@/components/UploadShell.vue";
import PrintToPdfModal from "@/components/PrintToPdfModal.vue";
import { DocIcon, DownloadIcon } from "@/components/icons";
import { loadPdfDocument } from "@/lib/pdfRender";
import { assertEditable, splitPdf } from "@/lib/pdfOps";
import {
  cutsToRanges,
  pagesLeftOut,
  rangePages,
  toCutsMode,
  toRangesMode,
} from "@/lib/splitRanges";
import { downloadAsZip, downloadBlob } from "@/lib/download";
import { useFillRow } from "@/lib/fillRow";

// shallowRef: pdfDoc is a pdf.js document with native private class
// fields — a plain ref() deep-wraps it in a reactive Proxy and breaks its
// internal methods. See pageViewer.js for the full explanation.
const masterFile = shallowRef(null);
const pdfDoc = shallowRef(null);
const pageCount = ref(0);
const cuts = ref(new Set()); // gapIndex (1..pageCount-1) that are active cuts
const excludedPages = ref(new Set()); // 1-indexed pages excluded from every output
const exporting = ref(false);
const blockedFilename = ref(null); // a file that could not be opened, for the modal

// "cuts": click the gaps between thumbnails. "ranges": type lettered
// from/to ranges in the side panel; they're in page order and never
// overlap, but can leave pages out. Switching converts one into the other
// without changing what gets exported (see toRangesMode / toCutsMode).
const mode = ref("cuts");
const customRanges = ref([]); // ranges mode: [{ start, end }]
const selectedRange = ref(-1); // highlighted range card, -1 for none

// Thumbnails grow to fill each row. In cuts mode every page is followed by
// a 40px cut button (`.gap-collapsed`), which the row has to fit too.
const gridEl = ref(null);
const { update: fitThumbs } = useFillRow(gridEl, () => (mode.value === "cuts" ? 40 : 0));
watch(mode, fitThumbs, { flush: "post" });

async function loadMasterFile(file) {
  let doc, bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
    await assertEditable(bytes);
    doc = await loadPdfDocument(bytes.slice());
  } catch (err) {
    console.error("Could not open PDF:", err);
    blockedFilename.value = file.name;
    return;
  }
  masterFile.value = { name: file.name, bytes };
  pdfDoc.value = doc;
  pageCount.value = doc.numPages;
  cuts.value = new Set();
  excludedPages.value = new Set();
  customRanges.value = cutsToRanges(new Set(), doc.numPages);
  selectedRange.value = -1;
}

function setMode(next) {
  if (next === mode.value) return;
  if (next === "ranges") {
    const converted = toRangesMode(cuts.value, excludedPages.value, pageCount.value);
    customRanges.value = converted.ranges;
    excludedPages.value = converted.excludedPages;
  } else {
    const converted = toCutsMode(customRanges.value, excludedPages.value, pageCount.value);
    cuts.value = converted.cuts;
    excludedPages.value = converted.excludedPages;
  }
  selectedRange.value = -1;
  mode.value = next;
}

function toggleCut(gapIndex) {
  const next = new Set(cuts.value);
  if (next.has(gapIndex)) next.delete(gapIndex);
  else next.add(gapIndex);
  cuts.value = next;
}

function togglePageExclusion(pageNumber) {
  const next = new Set(excludedPages.value);
  if (next.has(pageNumber)) next.delete(pageNumber);
  else next.add(pageNumber);
  excludedPages.value = next;
}

const pageIndexes = computed(() => Array.from({ length: pageCount.value }, (_, i) => i));

// The ranges the export will use, from whichever mode is active.
const ranges = computed(() =>
  mode.value === "ranges" ? customRanges.value : cutsToRanges(cuts.value, pageCount.value)
);
const leftOutCount = computed(() =>
  mode.value === "ranges" ? pagesLeftOut(customRanges.value, excludedPages.value, pageCount.value).length : 0
);

// Which range (0-indexed) each page belongs to, for the "Not in a range"
// tag and the selected range's border; undefined for pages outside them all.
const rangeOfPage = computed(() => {
  const out = [];
  ranges.value.forEach((r, i) => {
    for (let p = r.start; p <= r.end; p++) out[p] = i;
  });
  return out;
});

// How many ranges will actually produce an output file once excluded pages
// are dropped from each — a range that's entirely excluded pages yields no
// file at all (see splitPdf).
const effectiveRangeCount = computed(
  () => ranges.value.filter((r) => rangePages(r, excludedPages.value).kept.length > 0).length
);
const remainingPageCount = computed(() => pageCount.value - excludedPages.value.size);
const outputFileCount = computed(() => effectiveRangeCount.value);
const nothingToExport = computed(() => effectiveRangeCount.value === 0);

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const dockMeta = computed(() => {
  const excluded = excludedPages.value.size;
  if (remainingPageCount.value === 0) return "Every page is excluded — nothing to split";
  if (mode.value === "ranges") {
    if (nothingToExport.value) return "No pages left in any range — nothing to export";
    const left = leftOutCount.value;
    const ex = left ? ` · ${count(left, "page")} left out` : "";
    return `${count(outputFileCount.value, "file")} after split${ex}`;
  }
  if (cuts.value.size === 0) {
    return excluded === 0
      ? `${count(pageCount.value, "page")} · no cuts yet`
      : `${remainingPageCount.value} of ${count(pageCount.value, "page")} · ${excluded} excluded · no cuts yet`;
  }
  return excluded === 0
    ? `${count(effectiveRangeCount.value, "file")} after split`
    : `${count(effectiveRangeCount.value, "file")} after split · ${count(excluded, "page")} excluded`;
});

async function handleExport() {
  if (!masterFile.value || nothingToExport.value) return;
  exporting.value = true;
  const baseName = masterFile.value.name.replace(/\.pdf$/i, "");
  try {
    const outputs = await splitPdf(masterFile.value.bytes, ranges.value, excludedPages.value);
    if (outputs.length === 1) {
      downloadBlob(
        new Blob([outputs[0].bytes], { type: "application/pdf" }),
        baseName + "-split.pdf"
      );
    } else {
      await downloadAsZip(
        outputs.map((o) => ({ name: o.name, bytes: o.bytes })),
        baseName + "-split.zip"
      );
    }
  } catch (err) {
    console.error("Split export failed:", err);
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <div class="page">
    <NavBar />

    <UploadShell
      v-if="!masterFile"
      title="Drop a PDF to split"
      subtitle="Click a gap between pages to mark a cut point, or switch to Ranges to type page ranges."
      @file-chosen="loadMasterFile"
    />

    <template v-else>
      <div class="split-layout" :class="{ 'with-panel': mode === 'ranges' }">
        <div class="split-main">
          <div ref="gridEl" class="grid" :class="{ 'grid-ranges': mode === 'ranges' }">
            <template v-for="pageIdx in pageIndexes" :key="pageIdx">
              <div
                class="remove-slot"
                :class="{
                  marked: excludedPages.has(pageIdx + 1),
                  outside: mode === 'ranges' && rangeOfPage[pageIdx + 1] === undefined,
                  'in-selected-range': mode === 'ranges' && rangeOfPage[pageIdx + 1] === selectedRange,
                }"
              >
                <PageThumbnail :pdf-doc="pdfDoc" :page-number="pageIdx + 1" :display-number="pageIdx + 1" />
                <template v-if="mode === 'ranges' && rangeOfPage[pageIdx + 1] === undefined">
                  <span class="remove-tag outside-tag">Not in a range</span>
                </template>
                <RemoveBadge
                  v-if="!(mode === 'ranges' && rangeOfPage[pageIdx + 1] === undefined)"
                  :excluded="excludedPages.has(pageIdx + 1)"
                  :include-label="`Include page ${pageIdx + 1}`"
                  :exclude-label="`Exclude page ${pageIdx + 1}`"
                  @toggle="togglePageExclusion(pageIdx + 1)"
                />
              </div>
              <CutPoint
                v-if="mode === 'cuts' && pageIdx + 1 < pageCount"
                :active="cuts.has(pageIdx + 1)"
                @toggle="toggleCut(pageIdx + 1)"
              />
            </template>
          </div>
        </div>
      </div>

      <div class="dock" :class="{ 'has-strip': mode === 'ranges' }">
        <!-- Rises out of the dock's top edge, like a search bar's suggestions,
             and slides back into it when switching to cuts. -->
        <Transition name="strip">
          <RangesPanel
            v-if="mode === 'ranges'"
            v-model:ranges="customRanges"
            :page-count="pageCount"
            :excluded-pages="excludedPages"
            :selected-index="selectedRange"
            @select="selectedRange = $event"
          />
        </Transition>
        <div class="dock-left">
          <div class="dock-icon-box">
            <DocIcon />
          </div>
          <div>
            <h1 class="dock-title">{{ masterFile.name }}</h1>
            <p class="dock-meta">{{ dockMeta }}</p>
          </div>
        </div>
        <div class="dock-right">
          <div class="mode-switch" role="group" aria-label="Split mode">
            <button type="button" :class="{ on: mode === 'cuts' }" :aria-pressed="mode === 'cuts'" @click="setMode('cuts')">
              Cuts
            </button>
            <button
              type="button"
              :class="{ on: mode === 'ranges' }"
              :aria-pressed="mode === 'ranges'"
              @click="setMode('ranges')"
            >
              Ranges
            </button>
          </div>
          <button class="export-btn" :disabled="exporting || nothingToExport" @click="handleExport">
            <DownloadIcon />
            {{ exporting ? "Exporting…" : outputFileCount > 1 ? "Export ZIP" : "Export PDF" }}
          </button>
        </div>
      </div>
    </template>

    <PrintToPdfModal
      v-if="blockedFilename"
      :filename="blockedFilename"
      @close="blockedFilename = null"
    />
  </div>
</template>
