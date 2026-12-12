import { describe, it, expect, vi } from "vitest";
import Split from "@/pages/Split.vue";
import UploadShell from "@/components/UploadShell.vue";
import CutPoint from "@/components/CutPoint.vue";
import { makeFingerprintedPdfBytes, toFakeFile, readFingerprint } from "../helpers/samplePdf";
import { mountWithRouter, flush } from "../helpers/testRouter";

async function mountSplit() {
  return mountWithRouter(Split);
}

async function mountWithMaster(widths) {
  const bytes = await makeFingerprintedPdfBytes(widths);
  const wrapper = await mountSplit();
  await wrapper.findComponent(UploadShell).vm.$emit("file-chosen", toFakeFile(bytes, "master.pdf"));
  await flush(wrapper);
  return wrapper;
}

describe("Split.vue — display", () => {
  it("renders one CutPoint per internal gap (pageCount - 1), not after the last page", async () => {
    const wrapper = await mountWithMaster([1, 2, 3, 4]);
    const cutPoints = wrapper.findAllComponents(CutPoint);
    expect(cutPoints.length).toBe(3); // 4 pages -> 3 internal gaps
  });

  it("a single-page PDF has zero cut points", async () => {
    const wrapper = await mountWithMaster([1]);
    expect(wrapper.findAllComponents(CutPoint).length).toBe(0);
  });

  it("shows 'no cuts yet' with the full page count before any cut is made", async () => {
    const wrapper = await mountWithMaster([1, 2, 3]);
    expect(wrapper.find(".dock-meta").text()).toContain("no cuts yet");
    expect(wrapper.find(".dock-meta").text()).toContain("3 pages");
  });
});

describe("Split.vue — toggling cuts", () => {
  it("clicking a CutPoint marks it active; clicking again clears it", async () => {
    const wrapper = await mountWithMaster([1, 2, 3]);
    const cutPoints = wrapper.findAllComponents(CutPoint);
    expect(cutPoints[0].props("active")).toBe(false);

    await cutPoints[0].vm.$emit("toggle");
    await flush(wrapper);
    expect(wrapper.findAllComponents(CutPoint)[0].props("active")).toBe(true);

    await wrapper.findAllComponents(CutPoint)[0].vm.$emit("toggle");
    await flush(wrapper);
    expect(wrapper.findAllComponents(CutPoint)[0].props("active")).toBe(false);
  });

  it("one cut produces 2 output files in the dock summary", async () => {
    const wrapper = await mountWithMaster([1, 2, 3, 4]);
    await wrapper.findAllComponents(CutPoint)[1].vm.$emit("toggle"); // cut after page 2
    await flush(wrapper);
    expect(wrapper.find(".dock-meta").text()).toContain("2 files after split");
    expect(wrapper.find(".export-btn").text()).toContain("Export ZIP");
  });

  it("with no cuts, the export button says 'Export PDF' (single file, not a zip)", async () => {
    const wrapper = await mountWithMaster([1, 2, 3]);
    expect(wrapper.find(".export-btn").text()).toContain("Export PDF");
  });
});

describe("Split.vue — export correctness", () => {
  it("exporting with no cuts downloads a single PDF containing all pages unchanged", async () => {
    const wrapper = await mountWithMaster([10, 20, 30]);

    let capturedBlob = null;
    const originalCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = vi.fn((blob) => {
      capturedBlob = blob;
      return "blob:mock";
    });

    await wrapper.find(".export-btn").trigger("click");
    await flush(wrapper);
    URL.createObjectURL = originalCreateObjectURL;

    expect(capturedBlob.type).toBe("application/pdf");
    const widths = await readFingerprint(new Uint8Array(await capturedBlob.arrayBuffer()));
    expect(widths).toEqual([10, 20, 30]);
  });

  it("exporting with cuts produces a ZIP containing correctly-split PDFs", async () => {
    const wrapper = await mountWithMaster([10, 20, 30, 40, 50]);
    // Cut after page 2 and after page 4: [1-2], [3-4], [5]
    await wrapper.findAllComponents(CutPoint)[1].vm.$emit("toggle");
    await flush(wrapper);
    await wrapper.findAllComponents(CutPoint)[3].vm.$emit("toggle");
    await flush(wrapper);

    let capturedBlob = null;
    const originalCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = vi.fn((blob) => {
      capturedBlob = blob;
      return "blob:mock";
    });
    const errorSpy = vi.spyOn(console, "error");

    await wrapper.find(".export-btn").trigger("click");
    await vi.waitFor(() => expect(capturedBlob).not.toBeNull(), { timeout: 15000 });
    URL.createObjectURL = originalCreateObjectURL;
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();

    expect(capturedBlob).not.toBeNull();
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(await capturedBlob.arrayBuffer());
    const filenames = Object.keys(zip.files).sort();
    expect(filenames).toEqual(["split-1-2.pdf", "split-3-4.pdf", "split-5-5.pdf"]);

    const firstBytes = await zip.files["split-1-2.pdf"].async("uint8array");
    expect(await readFingerprint(firstBytes)).toEqual([10, 20]);
    const secondBytes = await zip.files["split-3-4.pdf"].async("uint8array");
    expect(await readFingerprint(secondBytes)).toEqual([30, 40]);
    const thirdBytes = await zip.files["split-5-5.pdf"].async("uint8array");
    expect(await readFingerprint(thirdBytes)).toEqual([50]);
  });
});

describe("Split.vue — excluding pages", () => {
  it("renders a bin badge on every page", async () => {
    const wrapper = await mountWithMaster([1, 2, 3]);
    expect(wrapper.findAll(".remove-badge-btn")).toHaveLength(3);
  });

  it("excluding a page with no cuts drops it from the single exported PDF", async () => {
    const wrapper = await mountWithMaster([10, 20, 30]);
    await wrapper.findAll(".remove-badge-btn")[1].trigger("click"); // exclude page 2 (width 20)
    await flush(wrapper);

    let capturedBlob = null;
    const originalCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = vi.fn((blob) => {
      capturedBlob = blob;
      return "blob:mock";
    });
    await wrapper.find(".export-btn").trigger("click");
    await flush(wrapper);
    URL.createObjectURL = originalCreateObjectURL;

    const widths = await readFingerprint(new Uint8Array(await capturedBlob.arrayBuffer()));
    expect(widths).toEqual([10, 30]);
  });

  it("excluding every page in one range drops that range's output file entirely", async () => {
    const wrapper = await mountWithMaster([10, 20, 30, 40, 50]);
    // Cut after page 2 and after page 4: [1-2], [3-4], [5]
    await wrapper.findAllComponents(CutPoint)[1].vm.$emit("toggle");
    await wrapper.findAllComponents(CutPoint)[3].vm.$emit("toggle");
    await flush(wrapper);

    // Exclude both pages of the middle range (3 and 4).
    const bins = wrapper.findAll(".remove-badge-btn");
    await bins[2].trigger("click");
    await bins[3].trigger("click");
    await flush(wrapper);

    expect(wrapper.find(".dock-meta").text()).toContain("2 files after split");

    let capturedBlob = null;
    const originalCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = vi.fn((blob) => {
      capturedBlob = blob;
      return "blob:mock";
    });
    await wrapper.find(".export-btn").trigger("click");
    await flush(wrapper);
    URL.createObjectURL = originalCreateObjectURL;

    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(await capturedBlob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(["split-1-2.pdf", "split-5-5.pdf"]);
  });

  it("disables export and shows a message once every page is excluded", async () => {
    const wrapper = await mountWithMaster([1, 2]);
    const bins = wrapper.findAll(".remove-badge-btn");
    await bins[0].trigger("click");
    await bins[1].trigger("click");
    await flush(wrapper);

    expect(wrapper.find(".export-btn").attributes("disabled")).toBeDefined();
    expect(wrapper.find(".dock-meta").text()).toContain("nothing to split");
  });

  it("regression: the cuts-mode summary says '1 file', '1 page' rather than '1 files', '1 pages'", async () => {
    const wrapper = await mountWithMaster([1, 2, 3, 4]);
    await wrapper.findAllComponents(CutPoint)[1].vm.$emit("toggle"); // cut after page 2
    await wrapper.findAll(".remove-badge-btn")[0].trigger("click"); // bin page 1
    await flush(wrapper);
    expect(wrapper.find(".dock-meta").text()).toBe("2 files after split · 1 page excluded");

    await wrapper.findAll(".remove-badge-btn")[2].trigger("click"); // bin 3
    await wrapper.findAll(".remove-badge-btn")[3].trigger("click"); // and 4: only 1–2 has pages
    await flush(wrapper);
    expect(wrapper.find(".dock-meta").text()).toBe("1 file after split · 3 pages excluded");

    const single = await mountWithMaster([1]);
    expect(single.find(".dock-meta").text()).toBe("1 page · no cuts yet");
  });
});

describe("Split.vue — ranges mode", () => {
  async function toRanges(wrapper) {
    const btn = wrapper.findAll(".mode-switch button").find((b) => b.text() === "Ranges");
    await btn.trigger("click");
    await flush(wrapper);
  }
  async function toCuts(wrapper) {
    const btn = wrapper.findAll(".mode-switch button").find((b) => b.text() === "Cuts");
    await btn.trigger("click");
    await flush(wrapper);
  }
  async function setField(wrapper, cardIndex, fieldIndex, value) {
    const input = wrapper.findAll(".range-card")[cardIndex].findAll("input[type=number]")[fieldIndex];
    input.element.value = String(value);
    await input.trigger("change");
    await flush(wrapper);
  }
  function fieldValues(wrapper, cardIndex) {
    const card = wrapper.findAll(".range-card")[cardIndex];
    return card.findAll("input[type=number]").map((i) => i.element.value);
  }
  async function captureExport(wrapper) {
    let capturedBlob = null;
    const original = URL.createObjectURL;
    URL.createObjectURL = vi.fn((blob) => {
      capturedBlob = blob;
      return "blob:mock";
    });
    await wrapper.find(".export-btn").trigger("click");
    await vi.waitFor(() => expect(capturedBlob).not.toBeNull(), { timeout: 15000 });
    URL.createObjectURL = original;
    return capturedBlob;
  }

  it("switching to ranges shows existing cuts as range cards and hides the scissors", async () => {
    const wrapper = await mountWithMaster([1, 2, 3, 4]);
    await wrapper.findAllComponents(CutPoint)[1].vm.$emit("toggle"); // cut after page 2
    await flush(wrapper);
    await toRanges(wrapper);

    expect(wrapper.findAllComponents(CutPoint)).toHaveLength(0);
    expect(wrapper.findAll(".range-card")).toHaveLength(2);
    expect(fieldValues(wrapper, 0)).toEqual(["1", "2"]);
    expect(fieldValues(wrapper, 1)).toEqual(["3", "4"]);
    // No range letters anywhere: the selected range shows as a red border.
    expect(wrapper.findAll(".range-tag")).toHaveLength(0);
    expect(wrapper.findAll(".range-chip")).toHaveLength(0);
  });

  it("the bin updates a range card's summary without changing its from/to", async () => {
    const wrapper = await mountWithMaster([1, 2, 3, 4]);
    await toRanges(wrapper);
    await wrapper.findAll(".remove-badge-btn")[2].trigger("click"); // bin page 3
    await flush(wrapper);
    expect(wrapper.find(".range-summary").text()).toBe("3 pages · skips 3");
    expect(fieldValues(wrapper, 0)).toEqual(["1", "4"]);
  });

  it("ranges can leave pages out, and those pages show as not in a range", async () => {
    const wrapper = await mountWithMaster([10, 20, 30, 40, 50]);
    await toRanges(wrapper);
    await setField(wrapper, 0, 1, 2); // A 1–2, pages 3–5 left out
    const slots = wrapper.findAll(".remove-slot");
    expect(slots.map((s) => s.classes("outside"))).toEqual([false, false, true, true, true]);
    expect(slots[3].find(".remove-badge-btn").exists()).toBe(false);
    expect(slots[3].text()).toContain("Not in a range");
    expect(wrapper.find(".dock-meta").text()).toContain("3 pages left out");
  });

  it("each range is its own file in a ZIP, and pages in gaps are left out", async () => {
    const wrapper = await mountWithMaster([10, 20, 30, 40]);
    await toRanges(wrapper);
    expect(wrapper.find(".range-merge").exists()).toBe(false);
    await setField(wrapper, 0, 1, 1); // A 1–1
    await wrapper.find(".range-add").trigger("click"); // B 2–4
    await flush(wrapper);
    await setField(wrapper, 1, 0, 3); // B 3–4, page 2 left out
    expect(wrapper.find(".dock-meta").text()).toContain("2 files after split");

    const blob = await captureExport(wrapper);
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(["split-1-1.pdf", "split-3-4.pdf"]);
    expect(await readFingerprint(await zip.files["split-3-4.pdf"].async("uint8array"))).toEqual([30, 40]);
  });

  it("ranges can't overlap: a 'to' past the next range's start is clamped", async () => {
    const wrapper = await mountWithMaster([1, 2, 3, 4, 5]);
    await toRanges(wrapper);
    await wrapper.find(".range-add").trigger("click"); // no gap: A 1–4, B 5–5
    await flush(wrapper);
    await setField(wrapper, 0, 1, 2); // A 1–2, gap 3–4
    expect(fieldValues(wrapper, 1)).toEqual(["5", "5"]);
    await setField(wrapper, 0, 1, 99); // clamped to just before B
    expect(fieldValues(wrapper, 0)).toEqual(["1", "4"]);
  });

  it("regression: a binned page that a range no longer covers is counted as left out once", async () => {
    const wrapper = await mountWithMaster([1, 2, 3, 4]);
    await toRanges(wrapper);
    await wrapper.findAll(".remove-badge-btn")[3].trigger("click"); // bin page 4
    await flush(wrapper);
    await setField(wrapper, 0, 1, 3); // A 1–3: page 4 is binned and outside
    expect(wrapper.find(".dock-meta").text()).toBe("1 file after split · 1 page left out");
  });

  it("removing a range leaves its pages out", async () => {
    const wrapper = await mountWithMaster([1, 2, 3, 4]);
    await toRanges(wrapper);
    await wrapper.find(".range-add").trigger("click"); // A 1–3, B 4–4
    await flush(wrapper);
    await wrapper.findAll(".range-remove")[1].trigger("click");
    await flush(wrapper);
    expect(wrapper.findAll(".range-card")).toHaveLength(1);
    expect(wrapper.findAll(".remove-slot")[3].classes("outside")).toBe(true);
  });

  it("gaps become binned sections in cuts mode and gaps again on the way back", async () => {
    const wrapper = await mountWithMaster([1, 2, 3, 4, 5]);
    await toRanges(wrapper);
    await setField(wrapper, 0, 1, 2); // A 1–2, gap 3–5
    await toCuts(wrapper);
    expect(wrapper.find(".split-notice").exists()).toBe(false);
    expect(wrapper.findAllComponents(CutPoint).map((c) => c.props("active"))).toEqual([false, true, false, false]);
    const bins = wrapper.findAll(".remove-badge-btn").map((b) => b.classes("active"));
    expect(bins).toEqual([false, false, true, true, true]);

    await toRanges(wrapper);
    expect(wrapper.findAll(".range-card")).toHaveLength(1);
    expect(fieldValues(wrapper, 0)).toEqual(["1", "2"]);
    expect(wrapper.findAll(".remove-slot.outside")).toHaveLength(3);
  });
});
