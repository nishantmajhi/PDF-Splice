import { describe, it, expect, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import RangesPanel from "@/components/RangesPanel.vue";

const r = (start, end) => ({ start, end });

function mountPanel(props) {
  return mount(RangesPanel, {
    props: { pageCount: 6, excludedPages: new Set(), selectedIndex: -1, ...props },
    attachTo: document.body,
  });
}

describe("RangesPanel.vue", () => {
  it("renders one card per range with its from/to", () => {
    const wrapper = mountPanel({ ranges: [r(1, 2), r(4, 6)] });
    const cards = wrapper.findAll(".range-card");
    expect(cards).toHaveLength(2);
    expect(cards[1].findAll("input").map((i) => i.element.value)).toEqual(["4", "6"]);
    wrapper.unmount();
  });

  it("hides and disables the remove button while there is only one range", () => {
    const wrapper = mountPanel({ ranges: [r(1, 6)] });
    const remove = wrapper.find(".range-remove");
    expect(remove.classes()).toContain("is-hidden");
    expect(remove.attributes("disabled")).toBeDefined();
    wrapper.unmount();
  });

  it("Add range fills the first gap, selects it, and scrolls it into view", async () => {
    const spy = vi.spyOn(Element.prototype, "scrollIntoView");
    const wrapper = mountPanel({ ranges: [r(1, 2), r(5, 6)] });
    await wrapper.find(".range-add").trigger("click");
    expect(wrapper.emitted("update:ranges")[0][0]).toEqual([r(1, 2), r(3, 4), r(5, 6)]);
    expect(wrapper.emitted("select")[0]).toEqual([1]);

    await wrapper.setProps({ ranges: [r(1, 2), r(3, 4), r(5, 6)] });
    await nextTick();
    expect(spy).toHaveBeenCalled();
    expect(spy.mock.contexts.at(-1)).toBe(wrapper.findAll(".range-card")[1].element);
    spy.mockRestore();
    wrapper.unmount();
  });

  it("Add range is disabled once every page is its own range", () => {
    const wrapper = mountPanel({ ranges: [r(1, 1), r(2, 2)], pageCount: 2 });
    expect(wrapper.find(".range-add").attributes("disabled")).toBeDefined();
    wrapper.unmount();
  });

  it("removing a range before the selected one keeps the same range selected", async () => {
    const wrapper = mountPanel({ ranges: [r(1, 2), r(3, 4), r(5, 6)], selectedIndex: 2 });
    await wrapper.findAll(".range-remove")[0].trigger("click");
    expect(wrapper.emitted("update:ranges")[0][0]).toEqual([r(3, 4), r(5, 6)]);
    expect(wrapper.emitted("select")[0]).toEqual([1]);
    wrapper.unmount();
  });

  it("removing the selected range clears the selection", async () => {
    const wrapper = mountPanel({ ranges: [r(1, 2), r(3, 4)], selectedIndex: 1 });
    await wrapper.findAll(".range-remove")[1].trigger("click");
    expect(wrapper.emitted("select")[0]).toEqual([-1]);
    wrapper.unmount();
  });

  it("a typed 'to' past the next range is clamped, and the box shows the clamped value", async () => {
    const wrapper = mountPanel({ ranges: [r(1, 2), r(5, 6)] });
    const to = wrapper.findAll(".range-card")[0].findAll("input")[1];
    to.element.value = "99";
    await to.trigger("change");
    expect(wrapper.emitted("update:ranges")[0][0]).toEqual([r(1, 4), r(5, 6)]);
    expect(to.element.value).toBe("4");
    wrapper.unmount();
  });

  it("summarises only ranges the bin changed", () => {
    const wrapper = mountPanel({ ranges: [r(1, 3), r(4, 4), r(5, 6)], excludedPages: new Set([2, 4]) });
    const cards = wrapper.findAll(".range-card");
    expect(cards[0].find(".range-summary").text()).toBe("2 pages · skips 2");
    expect(cards[1].find(".range-summary").text()).toBe("Every page is excluded, so no file");
    expect(cards[1].find(".range-summary").classes()).toContain("empty");
    expect(cards[2].find(".range-summary").exists()).toBe(false);
    wrapper.unmount();
  });

  it("clicking a card toggles its selection", async () => {
    const wrapper = mountPanel({ ranges: [r(1, 3), r(4, 6)], selectedIndex: 1 });
    await wrapper.findAll(".range-card")[0].trigger("click");
    await wrapper.findAll(".range-card")[1].trigger("click");
    expect(wrapper.emitted("select")).toEqual([[0], [-1]]);
    wrapper.unmount();
  });
});
