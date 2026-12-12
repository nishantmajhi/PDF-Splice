import { describe, it, expect, vi, beforeAll } from "vitest";
import { mount } from "@vue/test-utils";
import MergeFileCard from "@/components/MergeFileCard.vue";
import { loadPdfDocument } from "@/lib/pdfRender";
import { makeSamplePdfBytesNoText } from "../helpers/samplePdf";
import { warmPdfjs } from "../helpers/renderPdf";

beforeAll(warmPdfjs, 30000);

async function makeFile(name = "doc.pdf", pageCount = 2) {
  const bytes = await makeSamplePdfBytesNoText(pageCount);
  const pdfDoc = await loadPdfDocument(bytes.slice());
  return { name, bytes, pageCount, pdfDoc };
}

describe("MergeFileCard.vue", () => {
  it("renders the thumbnail (regression test for the onMounted timing fix)", async () => {
    const file = await makeFile();
    const wrapper = mount(MergeFileCard, { props: { file, index: 0, isDragging: false } });
    await vi.waitFor(() => expect(wrapper.find(".skeleton").exists()).toBe(false), { timeout: 15000 });
    const canvas = wrapper.find("canvas").element;
    expect(canvas.width).toBeGreaterThan(0);
  });

  it("shows the file name, and its page range on the thumbnail instead of a page count line", async () => {
    const file = await makeFile("Report.pdf", 4);
    const wrapper = mount(MergeFileCard, { props: { file, index: 1, isDragging: false, pageLabel: "7–10" } });
    expect(wrapper.find(".merge-card-name").text()).toBe("Report.pdf");
    expect(wrapper.find(".page-num").text()).toBe("7–10");
    expect(wrapper.find(".merge-card-meta").exists()).toBe(false);
  });

  it("emits preview with the file's data when the card is clicked", async () => {
    const file = await makeFile();
    const wrapper = mount(MergeFileCard, { props: { file, index: 0, isDragging: false } });
    await wrapper.find(".merge-card").trigger("click");
    expect(wrapper.emitted("preview")).toBeTruthy();
    // Not toBe(): Vue/test-utils' props handling doesn't guarantee the
    // emitted value is the exact same object reference (it may be a
    // reactive-wrapped view of it) — the app only cares that the right
    // data comes through, which InsertPreviewModal reads by field.
    expect(wrapper.emitted("preview")[0][0]).toEqual(file);
  });

  it("emits remove with the index (not the file) when the bin button is clicked", async () => {
    const file = await makeFile();
    const wrapper = mount(MergeFileCard, { props: { file, index: 3, isDragging: false } });
    await wrapper.find(".icon-btn").trigger("click");
    expect(wrapper.emitted("remove")).toBeTruthy();
    expect(wrapper.emitted("remove")[0]).toEqual([3]);
  });

  it("clicking remove does NOT also trigger a preview emit (click.stop works)", async () => {
    const file = await makeFile();
    const wrapper = mount(MergeFileCard, { props: { file, index: 0, isDragging: false } });
    await wrapper.find(".icon-btn").trigger("click");
    expect(wrapper.emitted("preview")).toBeFalsy();
  });

  it("falls back to the 1-indexed position when no page range is given", async () => {
    const file = await makeFile();
    const wrapper = mount(MergeFileCard, { props: { file, index: 8, isDragging: false } });
    expect(wrapper.find(".page-num").text()).toBe("9");
  });

  it("applies the dragging class when isDragging is true", async () => {
    const file = await makeFile();
    const wrapper = mount(MergeFileCard, { props: { file, index: 0, isDragging: true } });
    expect(wrapper.find(".merge-card").classes()).toContain("dragging");
  });
});
