<script setup>
import { ref, shallowRef, computed, nextTick, onUnmounted } from "vue";
import NavBar from "@/components/NavBar.vue";
import PageThumbnail from "@/components/PageThumbnail.vue";
import RemoveBadge from "@/components/RemoveBadge.vue";
import SpliceGap from "@/components/SpliceGap.vue";
import UploadShell from "@/components/UploadShell.vue";
import PrintToPdfModal from "@/components/PrintToPdfModal.vue";
import InsertPreviewModal from "@/components/InsertPreviewModal.vue";
import { DocIcon, DownloadIcon } from "@/components/icons";
import { loadPdfDocument } from "@/lib/pdfRender";
import { assertEditable, convertToPdfBytes, spliceIntoMasterPdf } from "@/lib/pdfOps";
import { isImage, isPdf, needsPrintToPdf } from "@/lib/fileHelpers";
import { splicePageNumbers } from "@/lib/spliceNumbering";
import { downloadBlob } from "@/lib/download";
import { placeInsert, takeInsert } from "@/lib/spliceMove";
import { createFlip } from "@/lib/flip";

// shallowRef (not ref) below: these all hold, or nest, pdf.js
// PDFDocumentProxy instances, which use native private class fields
// internally. A plain ref() deep-wraps object values in a reactive Proxy,
// and calling a pdf.js method through that proxy breaks — private field
// access throws "Cannot read private member ... from an object whose
// class did not declare it", because `this` becomes the Proxy instead of
// the real instance. Every mutation here already reassigns `.value`
// wholesale (spread/rebuild), so shallowRef's lack of deep reactivity
// costs nothing.
const masterFile = shallowRef(null); // { name, bytes }
const pdfDoc = shallowRef(null); // pdf.js document, for thumbnails
const pageCount = ref(0);
// 1-indexed master page numbers marked for exclusion from the spliced output.
const excludedMasterPages = ref(new Set());

// gapIndex -> array of { id, name, bytes } (bytes = pdf ready to splice),
// in the order they'll be spliced in at that gap
const inserts = shallowRef({});
const activeGap = ref(null);
const blockedFilename = ref(null); // triggers modal
const exporting = ref(false);
const converting = ref(null); // gapIndex currently converting
// Clicking a queued insert's thumbnail (in a SpliceGap) shows all of
// *that* file's pages in the same popup Merge uses — set to
// { name, pdfDoc, pageCount } to open it.
const previewInsert = shallowRef(null);

async function loadMasterFile(file) {
  let doc, bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
    await assertEditable(bytes);
    doc = await loadPdfDocument(bytes.slice());
  } catch (err) {
    // Encrypted, damaged, or not a PDF: the same print-to-PDF detour an
    // unsupported insert gets, since re-saving through a viewer is what
    // fixes all three.
    console.error("Could not open PDF:", err);
    blockedFilename.value = file.name;
    return;
  }
  masterFile.value = { name: file.name, bytes };
  pdfDoc.value = doc;
  pageCount.value = doc.numPages;
  inserts.value = {};
  activeGap.value = null;
  excludedMasterPages.value = new Set();
}

function toggleMasterPageExclusion(pageNumber) {
  const next = new Set(excludedMasterPages.value);
  if (next.has(pageNumber)) next.delete(pageNumber);
  else next.add(pageNumber);
  excludedMasterPages.value = next;
}

// Toggles whether a specific 1-indexed page *within* a queued insert file
// will be included when that file is spliced in. Rebuilds the item
// immutably so both `inserts` and, if that same item is open in the
// preview modal, `previewInsert` pick up the change.
function toggleInsertPageExclusion(gapIndex, itemId, pageNumber) {
  const list = inserts.value[gapIndex] || [];
  const nextList = list.map((item) => {
    if (item.id !== itemId) return item;
    const excludedPages = new Set(item.excludedPages);
    if (excludedPages.has(pageNumber)) excludedPages.delete(pageNumber);
    else excludedPages.add(pageNumber);
    return { ...item, excludedPages };
  });
  inserts.value = { ...inserts.value, [gapIndex]: nextList };
  if (previewInsert.value && previewInsert.value.id === itemId && previewInsert.value.gapIndex === gapIndex) {
    const updated = nextList.find((item) => item.id === itemId);
    previewInsert.value = { ...previewInsert.value, excludedPages: updated.excludedPages };
  }
}

async function handleGapFile(gapIndex, files, insertIndex) {
  const fileList = Array.isArray(files) ? files : [files];
  if (fileList.length === 0) return;

  const blocked = fileList.find((file) => needsPrintToPdf(file.name));
  if (blocked) {
    blockedFilename.value = blocked.name;
    return;
  }

  converting.value = gapIndex;
  try {
    // Convert every selected file first, so a failure partway through
    // doesn't leave a half-inserted batch, then splice them all in
    // together at the requested position, preserving selection order.
    const items = [];
    for (const file of fileList) {
      let bytes;
      if (isPdf(file.name)) {
        bytes = new Uint8Array(await file.arrayBuffer());
        await assertEditable(bytes);
      } else if (isImage(file.name)) {
        bytes = await convertToPdfBytes(file);
      } else {
        continue;
      }
      const insertDoc = await loadPdfDocument(bytes.slice());
      items.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        name: file.name,
        bytes,
        pdfDoc: insertDoc,
        pageCount: insertDoc.numPages,
        excludedPages: new Set(),
      });
    }
    const existing = inserts.value[gapIndex] || [];
    const at = insertIndex ?? existing.length;
    const nextList = [...existing.slice(0, at), ...items, ...existing.slice(at)];
    inserts.value = { ...inserts.value, [gapIndex]: nextList };
    activeGap.value = null;
  } catch (err) {
    console.error("Failed to prepare inserted page:", err);
    blockedFilename.value = fileList[0]?.name;
  } finally {
    converting.value = null;
  }
}

function removeInsert(gapIndex, itemId) {
  const remaining = (inserts.value[gapIndex] || []).filter((item) => item.id !== itemId);
  const next = { ...inserts.value };
  if (remaining.length === 0) {
    delete next[gapIndex];
  } else {
    next[gapIndex] = remaining;
  }
  inserts.value = next;
}

// --- Dragging a queued file anywhere on the grid ---------------------------
// While a file is dragged, `drag` holds it and the spot it would land on
// ({ gap, index }, index counting that gap's files without the dragged
// one). The grid renders `renderedInserts` — the layout as if it had
// already been dropped there — and slides everything else out of the way
// (see flip.js). Dropping keeps that layout; ending the drag anywhere else
// puts everything back.
const drag = shallowRef(null); // { id, item, base, target: { gap, index } }
const gridRef = ref(null);
const flip = createFlip(() => gridRef.value);

const renderedInserts = computed(() => {
  const d = drag.value;
  if (!d) return inserts.value;
  return placeInsert(d.base, d.item, d.target.gap, d.target.index);
});

function animateLayoutChange(change) {
  flip.capture();
  change();
  nextTick(flip.play);
}

function onDragStart(gapIndex, id) {
  const taken = takeInsert(inserts.value, id);
  if (!taken) return;
  // Wait a tick before restyling the dragged box as a placeholder, so the
  // browser's drag image is taken of the box as it looks now.
  setTimeout(() => {
    drag.value = {
      id,
      item: taken.item,
      base: taken.inserts,
      target: { gap: taken.gapIndex, index: taken.index },
    };
    // If the dragged box is re-rendered in another gap, its own dragend
    // never reaches us; the first mouse move after the drag ends does.
    window.addEventListener("mousemove", onMouseMoveAfterDrag);
  }, 0);
}

function onDragEnd() {
  endDragWithoutDrop();
}

function onMouseMoveAfterDrag(e) {
  if (e.buttons === 0) endDragWithoutDrop();
}

function endDragWithoutDrop() {
  window.removeEventListener("mousemove", onMouseMoveAfterDrag);
  if (!drag.value) return;
  animateLayoutChange(() => (drag.value = null));
}

function onGridDrop(e) {
  if (!drag.value) return;
  e.preventDefault();
  window.removeEventListener("mousemove", onMouseMoveAfterDrag);
  inserts.value = renderedInserts.value;
  drag.value = null;
}

onUnmounted(() => window.removeEventListener("mousemove", onMouseMoveAfterDrag));

// An element's box as laid out, ignoring any slide animation running on it,
// so the drop spot doesn't flicker while things are moving.
function layoutBox(el) {
  const r = el.getBoundingClientRect();
  const t = getComputedStyle(el).transform;
  let dx = 0;
  let dy = 0;
  if (t && t !== "none" && typeof DOMMatrixReadOnly !== "undefined") {
    const m = new DOMMatrixReadOnly(t);
    dx = m.m41;
    dy = m.m42;
  }
  return { left: r.left - dx, top: r.top - dy, width: r.width, height: r.height };
}

// Works out where the dragged file would land from what's under the
// pointer. Returns { gap, index }, or null to keep the current spot (over
// the placeholder itself, or empty space between rows).
function dropTargetAt(x, y) {
  const d = drag.value;
  if (!d || !gridRef.value) return null;
  for (const el of gridRef.value.querySelectorAll("[data-slot]")) {
    const box = layoutBox(el);
    if (x < box.left || x > box.left + box.width || y < box.top || y > box.top + box.height) continue;
    const rightHalf = x > box.left + box.width / 2;
    const gap = Number(el.dataset.gap);
    switch (el.dataset.slot) {
      case "master": {
        const page = Number(el.dataset.index);
        // Left half of a page: just before it. Right half: just after it.
        return rightHalf
          ? { gap: page + 1, index: 0 }
          : { gap: page, index: (d.base[page] || []).length };
      }
      case "insert": {
        if (el.dataset.id === d.id) return null;
        const index = (d.base[gap] || []).findIndex((item) => item.id === el.dataset.id);
        return { gap, index: rightHalf ? index + 1 : index };
      }
      case "plus": {
        const shown = renderedInserts.value[gap] || [];
        const before = shown.slice(0, Number(el.dataset.boundary)).filter((item) => item.id !== d.id);
        return { gap, index: before.length };
      }
      case "gap":
        return { gap, index: 0 };
    }
  }
  return null;
}

function onGridDragOver(e) {
  const d = drag.value;
  if (!d) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  const target = dropTargetAt(e.clientX, e.clientY);
  if (!target || (target.gap === d.target.gap && target.index === d.target.index)) return;
  animateLayoutChange(() => (drag.value = { ...d, target }));
}

const insertCount = computed(() =>
  Object.values(inserts.value).reduce((sum, arr) => sum + arr.length, 0)
);
// Pages, not files: a queued file contributes every page it has, and its
// excluded pages are subtracted from this same total below.
const insertedPageCount = computed(() =>
  Object.values(inserts.value).reduce(
    (sum, arr) => sum + arr.reduce((s, item) => s + item.pageCount, 0),
    0
  )
);
const totalPages = computed(() => pageCount.value + insertedPageCount.value);

// Effective (post-exclusion) page counts, used to decide whether there's
// anything left to export and what the dock summary should say.
const excludedInsertPageCount = computed(() =>
  Object.values(inserts.value).reduce(
    (sum, arr) => sum + arr.reduce((s, item) => s + item.excludedPages.size, 0),
    0
  )
);
const totalExcludedCount = computed(() => excludedMasterPages.value.size + excludedInsertPageCount.value);
const effectiveTotalPages = computed(() => totalPages.value - totalExcludedCount.value);

// The number every insert and master page will have once exported, not
// its position within its own file. See spliceNumbering.js.
const pageNumbers = computed(() =>
  splicePageNumbers(pageCount.value, renderedInserts.value, excludedMasterPages.value)
);
const insertPageNumbers = computed(() => pageNumbers.value.inserts);
const masterDisplayNumbers = computed(() => pageNumbers.value.master);

async function handleExport() {
  if (!masterFile.value || effectiveTotalPages.value === 0) return;
  exporting.value = true;
  try {
    const insertBytes = Object.fromEntries(
      Object.entries(inserts.value).map(([k, items]) => [
        k,
        items.map((item) => ({ bytes: item.bytes, excludedPages: item.excludedPages })),
      ])
    );
    const outBytes = await spliceIntoMasterPdf(
      masterFile.value.bytes,
      insertBytes,
      excludedMasterPages.value
    );
    downloadBlob(
      new Blob([outBytes], { type: "application/pdf" }),
      masterFile.value.name.replace(/\.pdf$/i, "") + "-spliced.pdf"
    );
  } catch (err) {
    console.error("Export failed:", err);
  } finally {
    exporting.value = false;
  }
}

const gaps = computed(() => {
  const arr = [];
  for (let i = 0; i <= pageCount.value; i++) arr.push(i);
  return arr;
});
</script>

<template>
  <div class="page">
    <NavBar />

    <UploadShell
      v-if="!masterFile"
      subtitle="Click any gap to insert a file, or a page's trash icon to exclude it."
      @file-chosen="loadMasterFile"
    />

    <template v-else>
      <div ref="gridRef" class="grid" @dragover="onGridDragOver" @drop="onGridDrop">
        <template v-for="gapIndex in gaps" :key="`gap-wrap-${gapIndex}`">
          <SpliceGap
            :gap-index="gapIndex"
            :inserts="renderedInserts[gapIndex] || []"
            :dragging-id="drag?.id ?? null"
            :is-active="activeGap === gapIndex"
            :is-converting="converting === gapIndex"
            :page-numbers="insertPageNumbers"
            @activate="activeGap = $event"
            @cancel="activeGap = null"
            @file-chosen="handleGapFile"
            @remove="removeInsert"
            @drag-start="onDragStart"
            @drag-end="onDragEnd"
            @preview-insert="previewInsert = $event"
          />
          <div
            v-if="gapIndex < pageCount"
            class="remove-slot"
            :class="{ marked: excludedMasterPages.has(gapIndex + 1) }"
            data-slot="master"
            :data-index="gapIndex"
            :data-flip="`m-${gapIndex}`"
          >
            <PageThumbnail
              :pdf-doc="pdfDoc"
              :page-number="gapIndex + 1"
              :display-number="masterDisplayNumbers.get(gapIndex) ?? gapIndex + 1"
            />
            <RemoveBadge
              :excluded="excludedMasterPages.has(gapIndex + 1)"
              :include-label="`Include page ${gapIndex + 1}`"
              :exclude-label="`Exclude page ${gapIndex + 1}`"
              @toggle="toggleMasterPageExclusion(gapIndex + 1)"
            />
          </div>
        </template>
      </div>

      <div class="dock">
        <div class="dock-left">
          <div class="dock-icon-box">
            <DocIcon />
          </div>
          <div>
            <h1 class="dock-title">{{ masterFile.name }}</h1>
            <p class="dock-meta">
              {{
                effectiveTotalPages === 0
                  ? "Every page is excluded — nothing to export"
                  : `${effectiveTotalPages} of ${totalPages} pages`
              }}
              <template v-if="insertCount > 0"> · {{ insertCount }} added</template>
              <template v-if="totalExcludedCount > 0"> · {{ totalExcludedCount }} excluded</template>
            </p>
          </div>
        </div>
        <button class="export-btn" :disabled="exporting || effectiveTotalPages === 0" @click="handleExport">
          <DownloadIcon />
          {{ exporting ? "Exporting…" : "Export PDF" }}
        </button>
      </div>
    </template>

    <InsertPreviewModal
      v-if="previewInsert"
      :file="previewInsert"
      :excluded-pages="previewInsert.excludedPages"
      @close="previewInsert = null"
      @toggle-exclude="toggleInsertPageExclusion(previewInsert.gapIndex, previewInsert.id, $event)"
    />

    <PrintToPdfModal
      v-if="blockedFilename"
      :filename="blockedFilename"
      @close="blockedFilename = null"
    />
  </div>
</template>
