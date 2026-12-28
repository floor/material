// test/components/button-group/button-group.test.ts

import { installGlobals } from "../../dom-globals";
import { corner } from "../../utils/corner";
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setComponentDefaults } from "../../../src/core/config/global";

// Set up JSDOM environment
let dom: JSDOM;
let document: Document;

let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
    url: "http://localhost",
    pretendToBeVisual: true,
  });
  document = dom.window.document;
  restoreDOM = installGlobals({
    document: document,
    window: dom.window,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent,
    CustomEvent: dom.window.CustomEvent,
    // Mock requestAnimationFrame for JSDOM.
    requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
  }, () => dom.window.close());
});

afterEach(() => {
  clearGlobalDefaults();
  restoreDOM?.();
});

// Import after setting up JSDOM
import createButtonGroup from "../../../src/components/button-group/button-group";
import {
  BUTTON_GROUP_DEFAULTS,
  BUTTON_GROUP_VARIANTS,
  BUTTON_GROUP_ORIENTATIONS,
  BUTTON_GROUP_DENSITY,
} from "../../../src/components/button-group/constants";

// The browser check samples actual geometry. JSDOM exposes the calculated
// endpoints here so the transfer and its caps can be checked with exact widths.
const endpoints = new WeakMap<HTMLElement, Keyframe[]>();
const motionButton = (button: HTMLElement, width: number, padding: number): void => {
  button.getBoundingClientRect = () => ({ width, height: 40 } as DOMRect);
  button.style.padding = `0 ${padding}px`;
  button.parentElement?.style.setProperty("--mtrl-button-group-press-duration", "450ms");
  button.parentElement?.style.setProperty("--mtrl-button-group-release-duration", "425ms");
  const icon = button.querySelector("svg");
  if (icon) icon.getBoundingClientRect = () => ({ width: 20, height: 20 } as DOMRect);
  button.getAnimations = () => [];
  button.animate = (frames) => {
    endpoints.set(button, frames as Keyframe[]);
    return {
      pause() {}, play() {}, cancel() {},
      effect: { getComputedTiming: () => ({ progress: 1 }) },
      finished: new Promise(() => {}),
    } as unknown as Animation;
  };
};
const pointer = (target: EventTarget, type: string): void => {
  target.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, button: 0 }));
};
const endpoint = (button: HTMLElement): Keyframe | undefined => endpoints.get(button)?.[1];

describe("Button Group Component", () => {
  describe("Creation", () => {
    it("should create a button group with default configuration", () => {
      const buttonGroup = createButtonGroup({
        buttons: [
          { text: "Button 1" },
          { text: "Button 2" },
          { text: "Button 3" },
        ],
      });

      expect(buttonGroup).toBeDefined();
      expect(buttonGroup.element).toBeDefined();
      expect(buttonGroup.element.tagName.toLowerCase()).toBe("div");
      expect(buttonGroup.buttons.length).toBe(3);
    });

    it("should create a button group with empty buttons array", () => {
      const buttonGroup = createButtonGroup({
        buttons: [],
      });

      expect(buttonGroup).toBeDefined();
      expect(buttonGroup.buttons.length).toBe(0);
    });

    it("should apply default variant (outlined)", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
      });

      expect(buttonGroup.getVariant()).toBe(BUTTON_GROUP_DEFAULTS.VARIANT);
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--outlined"),
      ).toBe(true);
    });

    it("should apply default orientation (horizontal)", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
      });

      expect(buttonGroup.getOrientation()).toBe(
        BUTTON_GROUP_DEFAULTS.ORIENTATION,
      );
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--horizontal"),
      ).toBe(true);
    });

    it('should set role="group" for accessibility', () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
      });

      expect(buttonGroup.element.getAttribute("role")).toBe("group");
    });

    it("should set aria-label when provided", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        ariaLabel: "Text formatting options",
      });

      expect(buttonGroup.element.getAttribute("aria-label")).toBe(
        "Text formatting options",
      );
    });
  });

  describe("Variants", () => {
    it("should apply filled variant", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        variant: "filled",
      });

      expect(buttonGroup.getVariant()).toBe("filled");
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--filled"),
      ).toBe(true);
    });

    it("should apply tonal variant", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        variant: "tonal",
      });

      expect(buttonGroup.getVariant()).toBe("tonal");
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--tonal"),
      ).toBe(true);
    });

    it("should apply elevated variant", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        variant: "elevated",
      });

      expect(buttonGroup.getVariant()).toBe("elevated");
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--elevated"),
      ).toBe(true);
    });

    it("should apply text variant", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        variant: "text",
      });

      expect(buttonGroup.getVariant()).toBe("text");
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--text"),
      ).toBe(true);
    });

    it("should change variant dynamically", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        variant: "outlined",
      });

      buttonGroup.setVariant("filled");

      expect(buttonGroup.getVariant()).toBe("filled");
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--filled"),
      ).toBe(true);
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--outlined"),
      ).toBe(false);
    });

    it("should normalize empty and invalid variants at initial creation", () => {
      for (const bad of ["", "bogus"]) {
        const buttonGroup = createButtonGroup({
          buttons: [{ text: "Test" }],
          variant: bad as any,
        });
        expect(buttonGroup.getVariant()).toBe("outlined");
        expect(buttonGroup.element.getAttribute("data-variant")).toBe("outlined");
        expect(buttonGroup.element.classList.contains("mtrl-button-group--outlined")).toBe(true);
        expect(buttonGroup.element.classList.contains(`mtrl-button-group--${bad}`)).toBe(false);
        expect(buttonGroup.buttons[0].element.classList.contains("mtrl-button--outlined")).toBe(true);
        expect(buttonGroup.buttons[0].element.classList.contains(`mtrl-button--${bad}`)).toBe(false);
        buttonGroup.destroy();
      }
    });

    it("should normalize empty and invalid variants to outlined", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        variant: "filled",
      });

      for (const bad of ["", "bogus"]) {
        buttonGroup.setVariant(bad as any);
        expect(buttonGroup.getVariant()).toBe("outlined");
        expect(buttonGroup.element.getAttribute("data-variant")).toBe("outlined");
        expect(buttonGroup.element.classList.contains("mtrl-button-group--outlined")).toBe(true);
        expect(buttonGroup.element.classList.contains(`mtrl-button-group--${bad}`)).toBe(false);
        expect(buttonGroup.buttons[0].element.classList.contains("mtrl-button--outlined")).toBe(true);
      }
      buttonGroup.destroy();
    });
  });

  describe("Orientation", () => {
    it("should apply vertical orientation", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        orientation: "vertical",
      });

      expect(buttonGroup.getOrientation()).toBe("vertical");
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--vertical"),
      ).toBe(true);
    });

    it("should change orientation dynamically", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        orientation: "horizontal",
      });

      buttonGroup.setOrientation("vertical");

      expect(buttonGroup.getOrientation()).toBe("vertical");
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--vertical"),
      ).toBe(true);
      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--horizontal"),
      ).toBe(false);
    });
  });

  describe("Density", () => {
    it("should apply comfortable density", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        density: "comfortable",
      });

      expect(buttonGroup.getDensity()).toBe("comfortable");
      expect(
        buttonGroup.element.classList.contains(
          "mtrl-button-group--density-comfortable",
        ),
      ).toBe(true);
    });

    it("should apply compact density", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        density: "compact",
      });

      expect(buttonGroup.getDensity()).toBe("compact");
      expect(
        buttonGroup.element.classList.contains(
          "mtrl-button-group--density-compact",
        ),
      ).toBe(true);
    });

    it("should move an xs connected group by two density steps", () => {
      const buttonGroup = createButtonGroup({
        kind: "connected",
        size: "xs",
        density: "compact",
        buttons: [{ text: "One" }, { text: "Two" }],
      });

      // Compact is two steps; the stylesheet turns the property into the
      // height, item padding and minimum width in 4px steps.
      expect(buttonGroup.element.style.getPropertyValue("--mtrl-density")).toBe("-2");
      const items = [...buttonGroup.element.querySelectorAll("button")];
      expect(items).toHaveLength(2);
      for (const item of items) {
        expect(item.classList.contains("mtrl-button--xs")).toBe(true);
      }
    });

    it("should change density dynamically", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        density: "default",
      });

      buttonGroup.setDensity("compact");

      expect(buttonGroup.getDensity()).toBe("compact");
      expect(
        buttonGroup.element.classList.contains(
          "mtrl-button-group--density-compact",
        ),
      ).toBe(true);
    });

    it("should normalize empty and invalid densities at initial creation", () => {
      for (const bad of ["", "tiny"]) {
        const buttonGroup = createButtonGroup({
          buttons: [{ text: "Test" }],
          density: bad as any,
        });
        expect(buttonGroup.getDensity()).toBe("default");
        expect(buttonGroup.element.getAttribute("data-density")).toBe("default");
        expect(buttonGroup.element.classList.contains(`mtrl-button-group--density-${bad}`)).toBe(false);
        expect(buttonGroup.element.style.getPropertyValue("--mtrl-density")).toBe("");
        buttonGroup.destroy();
      }
    });

    it("should normalize empty and invalid densities to default", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        density: "compact",
      });

      for (const bad of ["", "tiny"]) {
        buttonGroup.setDensity(bad as any);
        expect(buttonGroup.getDensity()).toBe("default");
        expect(buttonGroup.element.getAttribute("data-density")).toBe("default");
        expect(buttonGroup.element.classList.contains(`mtrl-button-group--density-${bad}`)).toBe(false);
        expect(buttonGroup.element.classList.contains("mtrl-button-group--density-compact")).toBe(false);
      }
      buttonGroup.destroy();
    });
  });

  describe("Global defaults", () => {
    const setDefaults = setComponentDefaults as (name: string, config: Record<string, unknown>) => void;

    it("uses valid configured global defaults as fallback for empty or invalid values", () => {
      setDefaults("button-group", { variant: "tonal", density: "compact" });
      try {
        for (const [variant, density] of [["", "tiny"], ["bogus", ""], ["bogus", "tiny"]] as const) {
          const buttonGroup = createButtonGroup({
            buttons: [{ text: "Test" }],
            variant: variant as any,
            density: density as any,
          });
          expect(buttonGroup.getVariant()).toBe("tonal");
          expect(buttonGroup.getDensity()).toBe("compact");
          expect(buttonGroup.element.getAttribute("data-variant")).toBe("tonal");
          expect(buttonGroup.element.classList.contains("mtrl-button-group--tonal")).toBe(true);
          expect(buttonGroup.element.getAttribute("data-density")).toBe("compact");
          expect(buttonGroup.element.classList.contains("mtrl-button-group--density-compact")).toBe(true);
          expect(buttonGroup.element.style.getPropertyValue("--mtrl-density")).toBe("-2");
          expect(buttonGroup.buttons[0].element.classList.contains("mtrl-button--tonal")).toBe(true);
          buttonGroup.destroy();
        }
        const omitted = createButtonGroup({ buttons: [{ text: "Test" }] });
        expect(omitted.getVariant()).toBe("tonal");
        expect(omitted.getDensity()).toBe("compact");
        expect(omitted.element.getAttribute("data-variant")).toBe("tonal");
        expect(omitted.element.getAttribute("data-density")).toBe("compact");
        omitted.destroy();
      } finally {
        clearGlobalDefaults();
      }
    });

    it("ignores invalid configured global defaults and keeps the built-in defaults", () => {
      setDefaults("button-group", { variant: "bogus", density: "tiny" });
      try {
        const buttonGroup = createButtonGroup({
          buttons: [{ text: "Test" }],
          variant: "" as any,
          density: "" as any,
        });
        expect(buttonGroup.getVariant()).toBe("outlined");
        expect(buttonGroup.getDensity()).toBe("default");
        expect(buttonGroup.element.getAttribute("data-variant")).toBe("outlined");
        expect(buttonGroup.element.getAttribute("data-density")).toBe("default");
        expect(buttonGroup.buttons[0].element.classList.contains("mtrl-button--outlined")).toBe(true);
        buttonGroup.destroy();
      } finally {
        clearGlobalDefaults();
      }
    });
  });

  describe("Button Access", () => {
    it("should get button by index", () => {
      const buttonGroup = createButtonGroup({
        buttons: [
          { text: "Button 1" },
          { text: "Button 2" },
          { text: "Button 3" },
        ],
      });

      const button = buttonGroup.getButton(1);
      expect(button).toBeDefined();
      expect(button?.getText()).toBe("Button 2");
    });

    it("should return undefined for invalid index", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
      });

      expect(buttonGroup.getButton(99)).toBeUndefined();
    });

    it("should get button by id", () => {
      const buttonGroup = createButtonGroup({
        buttons: [
          { text: "Button 1", id: "btn-1" },
          { text: "Button 2", id: "btn-2" },
        ],
      });

      const button = buttonGroup.getButtonById("btn-2");
      expect(button).toBeDefined();
      expect(button?.getText()).toBe("Button 2");
    });

    it("should get button by value", () => {
      const buttonGroup = createButtonGroup({
        buttons: [
          { text: "Button 1", value: "value-1" },
          { text: "Button 2", value: "value-2" },
        ],
      });

      const button = buttonGroup.getButtonById("value-2");
      expect(button).toBeDefined();
      expect(button?.getText()).toBe("Button 2");
    });
  });

  describe("Disabled State", () => {
    it("should disable entire button group", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Button 1" }, { text: "Button 2" }],
      });

      buttonGroup.disable();

      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--disabled"),
      ).toBe(true);
    });

    it("should enable entire button group", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
        disabled: true,
      });

      buttonGroup.enable();

      expect(
        buttonGroup.element.classList.contains("mtrl-button-group--disabled"),
      ).toBe(false);
    });

    it("should disable individual button", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Button 1" }, { text: "Button 2" }],
      });

      buttonGroup.disableButton(0);

      const button = buttonGroup.getButton(0);
      expect(button?.disabled?.isDisabled()).toBe(true);
    });

    it("should enable individual button", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Button 1", disabled: true }, { text: "Button 2" }],
      });

      buttonGroup.enableButton(0);

      const button = buttonGroup.getButton(0);
      expect(button?.disabled?.isDisabled()).toBe(false);
    });
  });

  describe("Events", () => {
    it("should emit click event when button is clicked", () => {
      let clickedIndex = -1;
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Button 1" }, { text: "Button 2" }],
      });

      buttonGroup.on("click", (event) => {
        clickedIndex = event.index;
      });

      // Simulate click on second button
      const button = buttonGroup.buttons[1];
      button.element.click();

      expect(clickedIndex).toBe(1);
    });

    it("should include button reference in event", () => {
      let eventButton: any = null;
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
      });

      buttonGroup.on("click", (event) => {
        eventButton = event.button;
      });

      buttonGroup.buttons[0].element.click();

      expect(eventButton).toBe(buttonGroup.buttons[0]);
    });

    it("should remove event listener with off()", () => {
      let clickCount = 0;
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
      });

      const handler = () => {
        clickCount++;
      };

      buttonGroup.on("click", handler);
      buttonGroup.buttons[0].element.click();
      expect(clickCount).toBe(1);

      buttonGroup.off("click", handler);
      buttonGroup.buttons[0].element.click();
      expect(clickCount).toBe(1); // Should not increment
    });
  });

  describe("Equal Width", () => {
    it("should apply equal-width class when enabled", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Short" }, { text: "Much Longer Button" }],
        equalWidth: true,
      });

      expect(
        buttonGroup.element.classList.contains(
          "mtrl-button-group--equal-width",
        ),
      ).toBe(true);
    });
  });

  describe("Button Position Classes", () => {
    it("should add position classes to buttons", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "First" }, { text: "Middle" }, { text: "Last" }],
      });

      expect(
        buttonGroup.buttons[0].element.classList.contains(
          "mtrl-button-group__button--first",
        ),
      ).toBe(true);
      expect(
        buttonGroup.buttons[1].element.classList.contains(
          "mtrl-button-group__button--middle",
        ),
      ).toBe(true);
      expect(
        buttonGroup.buttons[2].element.classList.contains(
          "mtrl-button-group__button--last",
        ),
      ).toBe(true);
    });

    it("should add single class when only one button", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Only" }],
      });

      expect(
        buttonGroup.buttons[0].element.classList.contains(
          "mtrl-button-group__button--single",
        ),
      ).toBe(true);
    });
  });

  describe("Destroy", () => {
    it("should clean up on destroy", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Button 1" }, { text: "Button 2" }],
      });

      const buttonCount = buttonGroup.buttons.length;
      expect(buttonCount).toBe(2);

      buttonGroup.destroy();

      expect(buttonGroup.buttons.length).toBe(0);
    });
  });

  describe("Chaining", () => {
    it("should support method chaining", () => {
      const buttonGroup = createButtonGroup({
        buttons: [{ text: "Test" }],
      });

      const result = buttonGroup
        .setVariant("filled")
        .setOrientation("vertical")
        .setDensity("compact")
        .disable()
        .enable();

      expect(result).toBe(buttonGroup);
    });
  });
});

// `ButtonGroupEvent.originalEvent` is declared `Event`. It held the button's
// forwarded payload object instead -- `{ event, element, originalEvent }` --
// because the handler read its argument as though it were the DOM event.
// So `.target`, `.preventDefault()` and everything else on it were absent,
// and the declared type said otherwise. Found by typing button's event map.
// Nothing here asserted the field's contents before.
describe("the event a group reports carries a real DOM event", () => {
  it("originalEvent is an Event, not the forwarded payload", () => {
    const group = createButtonGroup({ buttons: [{ text: "A", value: "a" }] });
    document.body.appendChild(group.element);
    let seen: any;
    group.on("click", (e: any) => { seen = e; });

    (group.element.querySelector("button") as HTMLElement).click();

    expect(seen.originalEvent instanceof Event).toBe(true);
    expect(seen.originalEvent.type).toBe("click");
    // The shape it used to hold, named so a regression is unmistakable.
    expect((seen.originalEvent as any).originalEvent).toBeUndefined();
  });

  it("and the rest of the group event still describes the button", () => {
    const group = createButtonGroup({ buttons: [{ text: "A", value: "a" }, { text: "B", value: "b" }] });
    document.body.appendChild(group.element);
    let seen: any;
    group.on("click", (e: any) => { seen = e; });

    (group.element.querySelectorAll("button")[1] as HTMLElement).click();

    expect(seen.index).toBe(1);
    expect(seen.button.element).toBe(group.element.querySelectorAll("button")[1]);
  });
});

describe("Button group selection (Material 3 kinds)", () => {
  const items = [
    { value: "explore", icon: "<svg></svg>", ariaLabel: "Explore", selected: true },
    { value: "taxi", icon: "<svg></svg>", ariaLabel: "Taxi" },
    { value: "islands", icon: "<svg></svg>", ariaLabel: "Islands" },
  ];

  it("renders icon-only items as icon buttons with aria-pressed", () => {
    const group = createButtonGroup({ kind: "connected", selection: "single", buttons: items });
    expect(group.element.getAttribute("data-kind")).toBe("connected");
    expect(group.element.classList.contains("mtrl-button-group--connected")).toBe(true);
    expect(group.element.classList.contains("mtrl-button-group--selectable")).toBe(true);
    expect(group.buttons).toHaveLength(3);
    expect(group.buttons[0].element.classList.contains("mtrl-icon-button")).toBe(true);
    expect(group.buttons[0].element.getAttribute("aria-pressed")).toBe("true");
    expect(group.buttons[1].element.getAttribute("aria-pressed")).toBe("false");
    expect(group.getSelected()).toEqual(["explore"]);
    group.destroy();
  });

  it("single selection: a click selects one and deselects the other, with a change event", () => {
    const group = createButtonGroup({ kind: "connected", selection: "single", buttons: items });
    const changes: string[][] = [];
    group.on("change", (event) => changes.push(event.values));
    group.buttons[1].element.click();
    expect(group.getSelected()).toEqual(["taxi"]);
    expect(group.buttons[0].element.getAttribute("aria-pressed")).toBe("false");
    expect(group.buttons[1].element.classList.contains("mtrl-button-group__button--selected")).toBe(true);
    expect(changes).toEqual([["taxi"]]);
    group.destroy();
  });

  it("icon buttons carry their own selected state along with the group's", () => {
    // Icon buttons expose select()/deselect() on their public API and keep
    // toggleState internal: the group must drive that API, or the icon of
    // the previously selected button stays lit.
    const group = createButtonGroup({ kind: "connected", selection: "single", required: true, buttons: items });
    expect(group.buttons[0].element.classList.contains("mtrl-icon-button--selected")).toBe(true);
    group.buttons[1].element.click();
    expect(group.buttons[1].element.classList.contains("mtrl-icon-button--selected")).toBe(true);
    expect(group.buttons[0].element.classList.contains("mtrl-icon-button--selected")).toBe(false);
    group.select("islands");
    expect(group.buttons[2].element.classList.contains("mtrl-icon-button--selected")).toBe(true);
    expect(group.buttons[1].element.classList.contains("mtrl-icon-button--selected")).toBe(false);
    group.destroy();
  });

  it("required: the selected button cannot be deselected", () => {
    const group = createButtonGroup({ kind: "connected", selection: "single", required: true, buttons: items });
    group.buttons[0].element.click();
    expect(group.getSelected()).toEqual(["explore"]);
    group.deselect("explore");
    expect(group.getSelected()).toEqual(["explore"]);
    group.destroy();
  });

  it("without required, clicking the selected button in single mode clears the selection", () => {
    const group = createButtonGroup({ selection: "single", buttons: items });
    group.buttons[0].element.click();
    expect(group.getSelected()).toEqual([]);
    group.destroy();
  });

  it("multi selection toggles independently", () => {
    const group = createButtonGroup({ kind: "standard", selection: "multi", buttons: items });
    group.buttons[1].element.click();
    group.buttons[2].element.click();
    expect(group.getSelected()).toEqual(["explore", "taxi", "islands"]);
    group.toggle("explore");
    expect(group.getSelected()).toEqual(["taxi", "islands"]);
    group.destroy();
  });

  it("change carries value in the element's shape: a string or null when single, an array when multi", () => {
    const single = createButtonGroup({ selection: "single", buttons: items });
    const multi = createButtonGroup({ selection: "multi", buttons: items });
    const values: unknown[] = [];
    single.on("change", (event) => values.push(event.value));
    multi.on("change", (event) => values.push(event.value));
    single.buttons[1].element.click();
    single.buttons[1].element.click(); // a second click clears a single group; deselect() is silent
    multi.buttons[1].element.click();
    multi.buttons[0].element.click();
    // "explore" starts selected
    expect(values).toEqual(["taxi", null, ["explore", "taxi"], ["taxi"]]);
    single.destroy();
    multi.destroy();
  });

  it("programmatic select, deselect and toggle honour single mode, silently", () => {
    const group = createButtonGroup({ selection: "single", buttons: items });
    const changes: string[][] = [];
    group.on("change", (event) => changes.push(event.values));
    group.select("islands");
    expect(group.getSelected()).toEqual(["islands"]);
    group.select("islands");
    group.toggle("explore");
    expect(group.getSelected()).toEqual(["explore"]);
    group.deselect("explore");
    expect(group.getSelected()).toEqual([]);
    expect(changes).toEqual([]);
    group.destroy();
  });

  it("selection none keeps plain buttons", () => {
    const group = createButtonGroup({ buttons: [{ text: "Bold", value: "b" }, { text: "Italic", value: "i" }] });
    group.buttons[0].element.click();
    expect(group.getSelected()).toEqual([]);
    expect(group.buttons[0].element.hasAttribute("aria-pressed")).toBe(false);
    expect(group.element.getAttribute("data-kind")).toBe("standard");
    group.destroy();
  });

  it("labels selected: the container carries the modifier and buttons keep icon and text", () => {
    const group = createButtonGroup({
      kind: "connected", selection: "single", labels: "selected",
      buttons: [{ value: "a", icon: "<svg></svg>", text: "Alpha", selected: true }, { value: "b", icon: "<svg></svg>", text: "Beta" }],
    });
    expect(group.element.classList.contains("mtrl-button-group--labels-selected")).toBe(true);
    expect(group.element.getAttribute("data-labels")).toBe("selected");
    expect(group.buttons[1].element.querySelector(".mtrl-button__text")?.textContent).toBe("Beta");
    expect(group.buttons[0].element.classList.contains("mtrl-button-group__button--selected")).toBe(true);
    const plain = createButtonGroup({ buttons: [{ text: "x", value: "x" }] });
    expect(plain.element.getAttribute("data-labels")).toBe("always");
    group.destroy();
    plain.destroy();
  });

  it("size and kind tokens are exposed as custom properties", () => {
    const group = createButtonGroup({ kind: "connected", size: "m", buttons: items.slice(0, 2) });
    expect(group.element.style.getPropertyValue("--mtrl-button-group-height")).toBe("56px");
    expect(group.element.style.getPropertyValue("--mtrl-button-group-gap")).toBe("2px");
    // The corners read the shape scale's tokens
    expect(group.element.style.getPropertyValue("--mtrl-button-group-inner-corner")).toBe(corner(8));
    expect(group.element.style.getPropertyValue("--mtrl-button-group-pressed-corner")).toBe(corner(4));
    for (const [size, pressed] of [["l", 12], ["xl", 16]] as const) {
      const sized = createButtonGroup({ kind: "connected", size, buttons: items.slice(0, 2) });
      expect(sized.element.style.getPropertyValue("--mtrl-button-group-pressed-corner")).toBe(corner(pressed));
      sized.destroy();
    }
    const standard = createButtonGroup({ kind: "standard", size: "xs", buttons: items.slice(0, 2) });
    expect(standard.element.style.getPropertyValue("--mtrl-button-group-gap")).toBe("18px");
    group.destroy();
    standard.destroy();
  });

  it("buttons take the group size, shape and toggle role", () => {
    const group = createButtonGroup({
      size: "m",
      shape: "square",
      selection: "single",
      buttons: [{ text: "Alpha", value: "a" }, { text: "Beta", value: "b", selected: true }],
    });
    const [alpha, beta] = group.buttons;
    expect(alpha.element.classList.contains("mtrl-button--m")).toBe(true);
    expect(alpha.element.classList.contains("mtrl-button--square")).toBe(true);
    expect(alpha.element.classList.contains("mtrl-button--toggle")).toBe(true);
    expect(beta.element.classList.contains("mtrl-button--selected")).toBe(true);
    expect(alpha.element.classList.contains("mtrl-button--selected")).toBe(false);

    // the group owns the selection: a click on a toggle button does not flip it twice
    alpha.element.click();
    expect(alpha.isSelected()).toBe(true);
    expect(beta.isSelected()).toBe(false);
    expect(beta.element.getAttribute("aria-pressed")).toBe("false");
  });

  it("density sets the scale's step and leaves the size's height alone", () => {
    const group = createButtonGroup({ size: "s", density: "compact", buttons: [{ text: "A" }] });
    // The height is the size's base; the stylesheet lowers it 4dp a step
    expect(group.element.style.getPropertyValue("--mtrl-button-group-height")).toBe("40px");
    expect(group.element.style.getPropertyValue("--mtrl-density")).toBe("-2");
    group.setDensity("comfortable");
    expect(group.element.style.getPropertyValue("--mtrl-density")).toBe("-1");
    group.setDensity("default");
    // A default group sets no step, so it follows a denser container
    expect(group.element.style.getPropertyValue("--mtrl-density")).toBe("");
    expect(group.element.style.getPropertyValue("--mtrl-button-group-height")).toBe("40px");
  });

  it("a pressed button in a standard group widens by 15% and its neighbours narrow", () => {
    const group = createButtonGroup({ buttons: [{ text: "A" }, { text: "B" }, { text: "C" }] });
    document.body.appendChild(group.element);
    group.buttons.forEach((b) => motionButton(b.element, 100, 16));
    pointer(group.buttons[1].element, "pointerdown");
    expect(endpoint(group.buttons[1].element)?.width).toBe("115px");
    expect(endpoint(group.buttons[0].element)?.width).toBe("92.5px");
    expect(endpoint(group.buttons[0].element)?.paddingRight).toBe("8.5px");
    expect(endpoint(group.buttons[2].element)?.width).toBe("92.5px");
    expect(endpoint(group.buttons[2].element)?.paddingLeft).toBe("8.5px");
    pointer(document, "pointerup");
    expect(endpoints.get(group.buttons[1].element)?.[0].width).toBe("115px");
    expect(endpoint(group.buttons[1].element)?.width).toBe("100px");
    expect(endpoint(group.buttons[0].element)?.width).toBe("100px");
    expect(endpoint(group.buttons[0].element)?.paddingRight).toBe("16px");
    group.destroy();
  });

  it("a neighbour gives no more than its facing padding; an end button takes all its growth from one side", () => {
    const group = createButtonGroup({ buttons: [{ text: "A" }, { text: "B" }] });
    document.body.appendChild(group.element);
    group.buttons.forEach((b) => motionButton(b.element, 100, 4));
    pointer(group.buttons[0].element, "pointerdown");
    // 15% of 100 is 15, but the neighbour's facing padding is 4: it gives the
    // padding and no more, so its label never clips, and the pressed button
    // grows by what it actually got
    expect(endpoint(group.buttons[1].element)?.width).toBe("96px");
    expect(endpoint(group.buttons[1].element)?.paddingLeft).toBe("0px");
    expect(endpoint(group.buttons[0].element)?.width).toBe("104px");
    pointer(document, "pointerup");
  });

  it("at each size a neighbour gives up to that size's facing padding", () => {
    // The token paddings are 12 at xs, 16 at s and 24 at m; the compression
    // limit stays 24. A pressed end button asks for 15 (15% of 100): xs caps
    // it at the 12dp padding, s and m sit under their own padding and give
    // the whole 15 with padding left over.
    const sizes: Array<["xs" | "s" | "m", number, number, string]> = [
      ["xs", 12, 12, "0px"],
      ["s", 16, 15, "1px"],
      ["m", 24, 15, "9px"],
    ];
    for (const [size, padding, limit, facingAfter] of sizes) {
      const group = createButtonGroup({ size, buttons: [{ text: "A" }, { text: "B" }] });
      document.body.appendChild(group.element);
      group.buttons.forEach((b) => motionButton(b.element, 100, padding));
      pointer(group.buttons[1].element, "pointerdown");
      expect(endpoint(group.buttons[0].element)?.width).toBe(`${100 - limit}px`);
      expect(endpoint(group.buttons[0].element)?.paddingRight).toBe(facingAfter);
      expect(endpoint(group.buttons[1].element)?.width).toBe(`${100 + limit}px`);
      pointer(document, "pointerup");
      group.destroy();
    }
  });

  it("in rtl the neighbour's facing side swaps", () => {
    const group = createButtonGroup({ buttons: [{ text: "A" }, { text: "B" }] });
    document.body.appendChild(group.element);
    group.element.style.direction = "rtl";
    group.buttons.forEach((b) => motionButton(b.element, 100, 16));
    pointer(group.buttons[1].element, "pointerdown");
    // 15% of 100 is 15, under the 16dp padding: the neighbour's left side,
    // the one facing the pressed button in rtl, gives it up; the right side
    // is untouched
    expect(endpoint(group.buttons[0].element)?.width).toBe("85px");
    expect(endpoint(group.buttons[0].element)?.paddingLeft).toBe("1px");
    expect(endpoint(group.buttons[0].element)?.paddingRight).toBe("16px");
    pointer(document, "pointerup");
  });

  it("icon buttons, which have no padding, still make room for a pressed neighbour", () => {
    const icon = '<svg viewBox="0 0 24 24"></svg>';
    const group = createButtonGroup({
      buttons: [
        { icon, ariaLabel: "A" },
        { icon, ariaLabel: "B" },
        { icon, ariaLabel: "C" },
      ],
    });
    document.body.appendChild(group.element);
    group.buttons.forEach((b) => motionButton(b.element, 40, 0));
    // the end button takes 15% of 40 from its only neighbour
    pointer(group.buttons[2].element, "pointerdown");
    expect(endpoint(group.buttons[2].element)?.width).toBe("46px");
    expect(endpoint(group.buttons[1].element)?.width).toBe("34px");
    // no padding to give: the group leaves it as the stylesheet set it
    expect(endpoint(group.buttons[1].element)?.paddingRight).toBe("0px");
    pointer(document, "pointerup");
    // a middle button shares its growth between both neighbours
    pointer(group.buttons[1].element, "pointerdown");
    expect(endpoint(group.buttons[1].element)?.width).toBe("46px");
    expect(endpoint(group.buttons[0].element)?.width).toBe("37px");
    expect(endpoint(group.buttons[2].element)?.width).toBe("37px");
    pointer(document, "pointerup");
    expect(group.buttons.map((b) => endpoint(b.element)?.width)).toEqual(["40px", "40px", "40px"]);
    group.destroy();
  });

  it("a neighbour gives up no more than the 24dp compression limit", () => {
    const group = createButtonGroup({ buttons: [{ text: "A" }, { text: "B" }] });
    document.body.appendChild(group.element);
    group.buttons.forEach((b) => motionButton(b.element, 200, 30));
    pointer(group.buttons[0].element, "pointerdown");
    // 15% of 200 would be 30
    expect(endpoint(group.buttons[1].element)?.width).toBe("176px");
    expect(endpoint(group.buttons[1].element)?.paddingLeft).toBe("6px");
    expect(endpoint(group.buttons[0].element)?.width).toBe("224px");
    pointer(document, "pointerup");
  });

  it("connected groups and expandedRatio 0 do not change widths on press", () => {
    const connected = createButtonGroup({ kind: "connected", buttons: [{ text: "A" }, { text: "B" }] });
    document.body.append(connected.element);
    connected.buttons.forEach((b) => motionButton(b.element, 100, 16));
    pointer(connected.buttons[0].element, "pointerdown");
    expect(endpoint(connected.buttons[0].element)).toBeUndefined();
    const still = createButtonGroup({ expandedRatio: 0, buttons: [{ text: "A" }, { text: "B" }] });
    document.body.append(still.element);
    still.buttons.forEach((b) => motionButton(b.element, 100, 16));
    pointer(still.buttons[0].element, "pointerdown");
    expect(endpoint(still.buttons[0].element)).toBeUndefined();
  });
});

