import { installGlobals } from "../../dom-globals";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createAssistChip, createFilterChip, createInputChip, createSuggestionChip, createChips, type ChipComponent, type ChipConfig } from "../../../src/components/chips";
import { setIcons } from "../../../src/core/icons/registry";
import { clearGlobalDefaults, setComponentDefaults } from "../../../src/core/config/global";
import * as publicAPI from "../../../src";

let dom: JSDOM;
let chips: ChipComponent[];
let groups: ReturnType<typeof createChips>[];
let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
  restoreDOM = installGlobals({ window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent, getComputedStyle: dom.window.getComputedStyle.bind(dom.window) }, () => dom.window.close());
  chips = []; groups = [];
});
afterEach(() => {
  try {
    for (const group of groups) group.destroy(); for (const chip of chips) chip.destroy();
  } finally {
    restoreDOM?.();
  }
});
const mount = (chip: ChipComponent) => { chips.push(chip); document.body.append(chip.element); return chip; };
const group = (items: ChipConfig[], multiSelect = true) => {
  const result = createChips({ chips: items, multiSelect });
  groups.push(result); document.body.append(result.element); return result;
};
const factories = { assist: createAssistChip, filter: createFilterChip, input: createInputChip, suggestion: createSuggestionChip } as const;
const ICON = '<svg viewBox="0 0 24 24"><path d="M1 1h10v10z"/></svg>';

describe("Material chip factories", () => {
  test("a caller-supplied onSelected on a public factory is never called", () => {
    const calls: string[] = [];
    // @ts-expect-error onSelected is not a public option: the test proves a caller's one is ignored
    const filter = createFilterChip({ label: "Filter", ripple: false, onSelected() { calls.push("filter"); } });
    // @ts-expect-error onSelected is not a public option: the test proves a caller's one is ignored
    const input = createInputChip({ label: "Input", ripple: false, onSelected() { calls.push("input"); } });
    // @ts-expect-error onSelected is not a public option: the test proves a caller's one is ignored
    const assist = createAssistChip({ label: "Assist", ripple: false, onSelected() { calls.push("assist"); } });
    // @ts-expect-error onSelected is not a public option: the test proves a caller's one is ignored
    const suggestion = createSuggestionChip({ label: "Suggestion", ripple: false, onSelected() { calls.push("suggestion"); } });
    filter.setSelected(true);
    input.setSelected(true);
    assist.setSelected(true);
    suggestion.setSelected(true);
    expect(calls).toEqual([]);
    for (const chip of [filter, input, assist, suggestion]) chip.destroy();
  });

  test("the four factories are exported; the generic factory and legacy variants are gone", () => {
    for (const [name, factory] of Object.entries(factories)) expect(publicAPI[`create${name[0].toUpperCase()}${name.slice(1)}Chip` as keyof typeof publicAPI]).toBe(factory);
    expect("createChip" in publicAPI).toBe(false);
  });
  for (const [type, factory] of Object.entries(factories)) {
    test(`${type}: a native, named action with fixed type and literal label text`, () => {
      const chip = mount(factory({ label: "<b>Label</b>", ripple: false }));
      expect(type).toBe(chip.getType());
      expect(chip.element.classList.contains(`mtrl-chip--${type}`)).toBe(true);
      expect(chip.element.classList.contains("mtrl-chip--filled")).toBe(false);
      expect(chip.action.tagName).toBe("BUTTON");
      expect(chip.action.type).toBe("button");
      expect(chip.action.textContent).toBe("<b>Label</b>");
      expect(chip.action.querySelector("b")).toBeNull();
      expect(chip.action.getAttribute("role")).toBe(["filter", "input"].includes(type) ? "checkbox" : null);
    });
    test(`${type}: disabled controls block activation and can be re-enabled`, () => {
      let calls = 0;
      const chip = mount(factory({ label: "Disabled", disabled: true, ripple: false, onClick: () => calls++ }));
      chip.action.click(); chip.element.click();
      expect(calls).toBe(0);
      expect(chip.isDisabled()).toBe(true);
      expect(chip.action.disabled).toBe(true);
      expect(chip.enable()).toBe(chip);
      chip.action.click();
      expect(calls).toBe(1);
      expect(chip.disable()).toBe(chip);
      chip.action.click();
      expect(calls).toBe(1);
    });
  }
  for (const factory of [createAssistChip, createSuggestionChip]) {
    test(`${factory.name} remains an action, never a selection`, () => {
      const chip = mount(factory({ label: "Action", ripple: false }));
      chip.action.click(); chip.setSelected(true).toggleSelected();
      expect(chip.isSelected()).toBe(false);
      expect(chip.action.hasAttribute("aria-checked")).toBe(false);
      expect(chip.element.hasAttribute("aria-selected")).toBe(false);
    });
  }
  for (const factory of [createFilterChip, createInputChip]) {
    test(`${factory.name} toggles once and reports the change payload`, () => {
      const callbacks: { selected: boolean; chip: ChipComponent; value: string | null }[] = [];
      const events: { selected: boolean; chip: ChipComponent; value: string | null }[] = [];
      const chip = mount(factory({ label: "Toggle", value: "toggle", ripple: false, onChange: (payload) => callbacks.push(payload) }));
      chip.on("change", payload => { expect(payload.chip).toBe(chip); events.push(payload); });
      chip.action.click();
      expect(chip.action.getAttribute("aria-checked")).toBe("true");
      expect(chip.element.querySelector<HTMLElement>(".mtrl-chip__checkmark")?.hidden).toBe(false);
      chip.action.click();
      expect(callbacks).toHaveLength(2);
      expect(events).toHaveLength(2);
      expect(callbacks[0]).toBe(events[0]);
      expect(callbacks[1]).toBe(events[1]);
      expect(callbacks).toEqual([
        { selected: true, chip, value: "toggle" },
        { selected: false, chip, value: "toggle" },
      ]);
      chip.setSelected(true);
      expect(events).toHaveLength(2);
    });
  }
  for (const factory of [createFilterChip, createInputChip]) {
    test(`${factory.name}: change carries the chip's value, as getValue() reads it in the handler`, () => {
      const seen: unknown[] = [];
      const valued = mount(factory({ label: "Vegetarian", value: "veg", ripple: false }));
      valued.on("change", payload => seen.push([payload.value, valued.getValue(), payload.selected]));
      valued.action.click();
      valued.action.click();
      expect(seen).toEqual([["veg", "veg", true], ["veg", "veg", false]]);
    });
  }
  for (const factory of [createFilterChip, createInputChip]) test(`${factory.name}: selection replaces the leading icon instead of duplicating it`, () => {
    const chip = mount(factory({ label: "Selectable", leadingIcon: ICON, ripple: false }));
    const leading = chip.element.querySelector<HTMLElement>(".mtrl-chip__leading-icon")!;
    const check = chip.element.querySelector<HTMLElement>(".mtrl-chip__checkmark")!;
    expect(leading.hidden).toBe(false); expect(check.hidden).toBe(true);
    expect(chip.element.classList.contains("mtrl-chip--swap")).toBe(true);
    chip.setSelected(true);
    expect(leading.hidden).toBe(true); expect(check.hidden).toBe(false);
    expect(chip.element.classList.contains("mtrl-chip--swap")).toBe(true);
    chip.setSelected(false);
    expect(leading.hidden).toBe(false); expect(check.hidden).toBe(true);
    expect(chip.element.classList.contains("mtrl-chip--swap")).toBe(true);
  });
  for (const factory of [createFilterChip, createInputChip]) test(`${factory.name}: selection without a leading icon grows the checkmark without --swap`, () => {
    const chip = mount(factory({ label: "Plain", ripple: false }));
    chip.setSelected(true);
    expect(chip.element.classList.contains("mtrl-chip--motion")).toBe(true);
    expect(chip.element.classList.contains("mtrl-chip--swap")).toBe(false);
    chip.setSelected(false);
    expect(chip.element.classList.contains("mtrl-chip--swap")).toBe(false);
  });
  test("input avatar takes precedence over the leading icon and survives selection", () => {
    const chip = mount(createInputChip({ label: "Ada", avatar: '<img src="ada.png" alt="">', leadingIcon: ICON, selected: true, ripple: false }));
    expect(chip.element.querySelector(".mtrl-chip__leading-icon img")).not.toBeNull();
    expect(chip.element.querySelector<HTMLElement>(".mtrl-chip__checkmark")?.hidden).toBe(true);
  });
  test("removal is a separate named button and does not activate or select the chip", () => {
    const requests: ChipComponent[] = [];
    let clicks = 0;
    const chip = mount(createInputChip({ label: "Ada", ripple: false, onClick: () => clicks++, onRemove: instance => requests.push(instance) }));
    const remove = chip.element.querySelector<HTMLButtonElement>(".mtrl-chip__remove")!;
    expect(remove.parentElement).toBe(chip.action.parentElement);
    expect(chip.action.contains(remove)).toBe(false);
    expect(remove.getAttribute("aria-label")).toBe("Remove Ada");
    remove.click();
    expect(requests).toEqual([chip]); expect(clicks).toBe(0); expect(chip.isSelected()).toBe(false);
    // Input chips are always removable, and on its own a chip leaves the page.
    expect(chip.element.isConnected).toBe(false);
    chip.setLabel("Grace"); expect(remove.getAttribute("aria-label")).toBe("Remove Grace");
    chip.disable(); expect(remove.disabled).toBe(true); remove.click(); expect(requests).toHaveLength(1);
  });
  test("removeLabel sets the input chip remove button's accessible name", () => {
    const chip = mount(createInputChip({ label: "Tag", removeLabel: "Delete tag", ripple: false }));
    const remove = chip.element.querySelector<HTMLButtonElement>(".mtrl-chip__remove")!;
    expect(remove.getAttribute("aria-label")).toBe("Delete tag");
  });
  test("an input chip without removeLabel falls back to Remove <label>", () => {
    const chip = mount(createInputChip({ label: "Tag", ripple: false }));
    const remove = chip.element.querySelector<HTMLButtonElement>(".mtrl-chip__remove")!;
    expect(remove.getAttribute("aria-label")).toBe("Remove Tag");
  });
  test("label/icon setters use the shared API, update existing nodes and retain explicit values", () => {
    const chip = mount(createAssistChip({ label: "First", value: "id", ripple: false }));
    expect(chip.setText("Second").setLeadingIcon(ICON).setTrailingIcon(ICON)).toBe(chip);
    expect(chip.getLabel()).toBe("Second"); expect(chip.getText()).toBe("Second"); expect(chip.getValue()).toBe("id");
    expect(chip.getIcon()).toBe(ICON);
    chip.setIcon("").setTrailingIcon("");
    expect(chip.element.querySelector<HTMLElement>(".mtrl-chip__leading-icon")?.hidden).toBe(true);
    expect(chip.element.querySelector<HTMLElement>(".mtrl-chip__trailing-icon")?.hidden).toBe(true);
    expect(chip.element.querySelectorAll(".mtrl-chip__label")).toHaveLength(1);
  });
  test("off and destroy release listeners, including removal callbacks", () => {
    let calls = 0;
    const chip = mount(createInputChip({ label: "Ada", ripple: false, onClick: () => calls++, onRemove: () => calls++ }));
    const listener = () => calls++;
    chip.on("change", listener).off("change", listener);
    chip.action.click(); expect(calls).toBe(1);
    const remove = chip.element.querySelector<HTMLButtonElement>(".mtrl-chip__remove")!;
    chip.destroy(); chip.action.click(); remove.click(); chip.element.click();
    expect(calls).toBe(1); expect(chip.element.isConnected).toBe(false);
  });
});

describe("chips-container integration", () => {
  test("mixed groups select only filter/input chips", () => {
    const set = group([{ type: "assist", label: "Action" }, { type: "suggestion", label: "Suggest" }, { type: "filter", label: "Filter" }, { type: "input", label: "Input" }]);
    for (const chip of set.getChips()) chip.action.click();
    expect(set.getSelectedValues()).toEqual(["filter", "input"]);
    // Grid cells: a one-action filter cell carries aria-selected; the input
    // chip has two actions, so its checkbox action carries the state; assist and
    // suggestion cells carry none.
    const [assist, suggest, filter, input] = set.getChips();
    expect(assist!.element.hasAttribute("aria-selected")).toBe(false);
    expect(suggest!.element.hasAttribute("aria-selected")).toBe(false);
    expect(filter!.element.getAttribute("aria-selected")).toBe("true");
    expect(input!.action.getAttribute("aria-checked")).toBe("true");
  });
  test("a bubbled keyboard activation toggles once; input removal does not select", () => {
    const set = group([{ label: "Filter" }, { type: "input", label: "Input" }]);
    const [filter, input] = set.getChips();
    filter.focus();
    // The focused target is the filter chip's cell.
    expect(document.activeElement).toBe(filter.element);
    filter.element.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(set.getSelectedValues()).toEqual(["filter"]);
    input.element.querySelector<HTMLButtonElement>(".mtrl-chip__remove")!.click();
    expect(set.getChips()).toEqual([filter]);
    expect(set.getSelectedValues()).toEqual(["filter"]);
  });
  test("arrow navigation skips disabled native actions", () => {
    const set = group([{ label: "First" }, { label: "Disabled", disabled: true }, { label: "Last" }]);
    const [first, , last] = set.getChips();
    first.focus();
    // One-action chips are focused as their cells.
    first.element.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(last.element);
    last.element.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(first.element);
  });
  test("destroy tears down child chips and ignores retained DOM references", () => {
    let calls = 0;
    const set = group([{ label: "Filter", onClick: () => calls++ }]);
    const [chip] = set.getChips();
    set.on("change", () => calls++);
    set.destroy(); chip.action.click(); chip.element.click();
    expect(calls).toBe(0); expect(set.getChips()).toEqual([]);
  });
});


test("explicit names stay on every chip's primary focus target after label edits", () => {
  for (const [type, factory] of Object.entries(factories)) {
    const standalone = mount(factory({ label: "Chip", ariaLabel: "Chip details", ripple: false }));
    const set = group([{ type: type as ChipConfig["type"], label: "Chip", ariaLabel: "Chip details", ripple: false }]);
    for (const chip of [standalone, set.getChips()[0]]) {
      chip.focus();
      expect(document.activeElement?.getAttribute("aria-label")).toBe("Chip details");
      chip.setLabel("Renamed").setText("Updated").setSelected(true).disable().enable();
      chip.focus();
      expect(document.activeElement?.getAttribute("aria-label")).toBe("Chip details");
    }
  }
});

// The remove glyph, as the DOM serializes it. A trailing menu keeps its own
// triangle. trailingIcon and component defaults stay above the registry, and
// clearing the trailing icon restores the glyph captured at creation.
const CLOSE_GLYPH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"></path></svg>';
const removeGlyph = (chip: ChipComponent) => chip.element.querySelector(".mtrl-chip__remove")!.innerHTML;

describe("chip: the icon registry", () => {
  afterEach(() => {
    setIcons({ close: null });
    clearGlobalDefaults();
  });

  test("the remove button draws the exact built-in glyph while the registry is empty", () => {
    expect(removeGlyph(mount(createInputChip({ label: "Ada", ripple: false })))).toBe(CLOSE_GLYPH);
  });

  test("an icon comes from the instance, then component defaults, then the registry, then the built-in", () => {
    setIcons({ close: "<i>registry</i>" });
    expect(removeGlyph(mount(createInputChip({ label: "Ada", ripple: false })))).toBe("<i>registry</i>");
    setComponentDefaults("chip", { trailingIcon: "<i>component</i>" });
    expect(removeGlyph(mount(createInputChip({ label: "Ada", ripple: false })))).toBe("<i>component</i>");
    expect(removeGlyph(mount(createInputChip({ label: "Ada", ripple: false, trailingIcon: "<i>instance</i>" })))).toBe("<i>instance</i>");
    expect(removeGlyph(mount(createInputChip({ label: "Ada", ripple: false, trailingIcon: "" })))).toBe("<i>registry</i>");
    setIcons({ close: null });
    clearGlobalDefaults();
    expect(removeGlyph(mount(createInputChip({ label: "Ada", ripple: false })))).toBe(CLOSE_GLYPH);
  });

  test("a trailing menu keeps its triangle when close is overridden", () => {
    setIcons({ close: "<i>registry</i>" });
    const menu = mount(createFilterChip({ label: "Price", trailingMenu: true, onTrailingClick: () => {}, ripple: false }));
    expect(menu.trailingAction!.innerHTML).toContain("M7 10l5 5 5-5z");
    expect(menu.trailingAction!.innerHTML).not.toContain("registry");
    const remove = mount(createFilterChip({ label: "Red", onTrailingClick: () => {}, ripple: false }));
    expect(remove.trailingAction!.innerHTML).toBe("<i>registry</i>");
  });

  test("clearing the trailing icon restores the glyph captured at creation", () => {
    setIcons({ close: "<i>registry</i>" });
    const chip = mount(createInputChip({ label: "Ada", ripple: false, trailingIcon: "<i>instance</i>" }));
    setIcons({ close: "<i>later</i>" });
    chip.setTrailingIcon("");
    expect(removeGlyph(chip)).toBe("<i>registry</i>");
    expect(removeGlyph(mount(createInputChip({ label: "Bea", ripple: false })))).toBe("<i>later</i>");
  });
});

// The trailing menu's own triangle, distinct from the remove glyph and from
// the select field's triangle. trailingIcon stays above expand-more.
const MENU_GLYPH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 10l5 5 5-5z"></path></svg>';
const menuGlyphOf = (chip: ChipComponent) => chip.trailingAction!.innerHTML;

describe("chip: the expand-more registry", () => {
  afterEach(() => {
    setIcons({ "expand-more": null, close: null });
    clearGlobalDefaults();
  });

  test("a trailing menu draws the exact built-in triangle while the registry is empty", () => {
    const chip = mount(createFilterChip({ label: "Price", trailingMenu: true, onTrailingClick: () => {}, ripple: false }));
    expect(menuGlyphOf(chip)).toBe(MENU_GLYPH);
  });

  test("an icon comes from the instance, then component defaults, then the registry, then the built-in", () => {
    setIcons({ "expand-more": "<i>registry</i>" });
    expect(menuGlyphOf(mount(createFilterChip({ label: "Price", trailingMenu: true, onTrailingClick: () => {}, ripple: false })))).toBe("<i>registry</i>");
    setComponentDefaults("chip", { trailingIcon: "<i>component</i>" });
    expect(menuGlyphOf(mount(createFilterChip({ label: "Price", trailingMenu: true, onTrailingClick: () => {}, ripple: false })))).toBe("<i>component</i>");
    expect(menuGlyphOf(mount(createFilterChip({ label: "Price", trailingMenu: true, trailingIcon: "<i>instance</i>", onTrailingClick: () => {}, ripple: false })))).toBe("<i>instance</i>");
    setIcons({ "expand-more": null });
    clearGlobalDefaults();
    expect(menuGlyphOf(mount(createFilterChip({ label: "Price", trailingMenu: true, onTrailingClick: () => {}, ripple: false })))).toBe(MENU_GLYPH);
  });

  test("expand-more does not replace the remove glyph", () => {
    setIcons({ "expand-more": "<i>registry</i>" });
    expect(removeGlyph(mount(createInputChip({ label: "Ada", ripple: false })))).toBe(CLOSE_GLYPH);
  });

  test("clearing the trailing icon restores the menu glyph captured at creation", () => {
    setIcons({ "expand-more": "<i>registry</i>" });
    const chip = mount(createFilterChip({ label: "Price", trailingMenu: true, trailingIcon: "<i>instance</i>", onTrailingClick: () => {}, ripple: false }));
    setIcons({ "expand-more": "<i>later</i>" });
    chip.setTrailingIcon("");
    expect(menuGlyphOf(chip)).toBe("<i>registry</i>");
    expect(menuGlyphOf(mount(createFilterChip({ label: "Size", trailingMenu: true, onTrailingClick: () => {}, ripple: false })))).toBe("<i>later</i>");
  });
});
