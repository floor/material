import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../../dom-globals";
import {
  type BaseComponentConfig,
  createComponentConfig,
  mergeComponentConfig,
} from "../../../src/core/config/component";
import {
  clearGlobalDefaults,
  setComponentDefaults,
} from "../../../src/core/config/global";
import { createBaseConfig as createBadgeConfig } from "../../../src/components/badge/config";
import { createConfig as createBottomAppBarConfig } from "../../../src/components/bottom-app-bar/config";
import { createBaseConfig as createButtonConfig } from "../../../src/components/button/config";
import { createBaseConfig as createCardConfig } from "../../../src/components/card/config";
import { createBaseConfig as createDatepickerConfig } from "../../../src/components/datepicker/config";
import { createBaseConfig as createDialogConfig } from "../../../src/components/dialog/config";
import { createBaseConfig as createExtendedFabConfig } from "../../../src/components/extended-fab/config";
import { createBaseConfig as createMenuConfig } from "../../../src/components/menu/config";
import {
  createTabConfig,
  createTabsConfig,
} from "../../../src/components/tabs/config";
import { createConfig as createToolbarConfig } from "../../../src/components/toolbar/config";
import { createBaseConfig as createTooltipConfig } from "../../../src/components/tooltip/config";
import { createConfig as createTopAppBarConfig } from "../../../src/components/top-app-bar/config";
import { createFilterChip } from "../../../src/components/chips/factories";
import { createDeferredMenu } from "../../../src/components/menu/deferred";

describe("mergeComponentConfig — explicit undefined keeps defaults (#1458)", () => {
  let restoreGlobals: (() => void) | undefined;

  beforeAll(() => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
    restoreGlobals = installGlobals({
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      HTMLButtonElement: dom.window.HTMLButtonElement,
      Element: dom.window.Element,
      Node: dom.window.Node,
      Event: dom.window.Event,
      CustomEvent: dom.window.CustomEvent,
      MouseEvent: dom.window.MouseEvent,
      KeyboardEvent: dom.window.KeyboardEvent,
      DOMException: dom.window.DOMException,
      MutationObserver: dom.window.MutationObserver,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
      cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    });
  });

  afterAll(() => {
    restoreGlobals?.();
  });

  afterEach(() => {
    clearGlobalDefaults();
  });

  test("preserves built-in defaults when userConfig passes explicit undefined", () => {
    const defaults = {
      variant: "filled",
      size: "s",
      disabled: false,
      count: 3,
      items: ["a"],
    };

    const result = createComponentConfig(
      defaults,
      {
        variant: undefined,
        size: undefined,
        disabled: undefined,
        count: undefined,
        items: undefined,
      },
      "button",
    );

    expect(result.variant).toBe("filled");
    expect(result.size).toBe("s");
    expect(result.disabled).toBe(false);
    expect(result.count).toBe(3);
    expect(result.items).toEqual(["a"]);
  });

  test("preserves defined global defaults over built-in defaults on explicit undefined", () => {
    setComponentDefaults("button", {
      variant: "outlined",
      disabled: true,
      parent: null,
    });

    const defaults = {
      variant: "filled",
      disabled: false,
      parent: "body" as string | null,
      size: "s",
    };

    const result = createComponentConfig(
      defaults,
      {
        variant: undefined,
        disabled: undefined,
        parent: undefined,
        size: undefined,
      },
      "button",
    );

    expect(result.variant).toBe("outlined");
    expect(result.disabled).toBe(true);
    expect(result.parent).toBeNull();
    expect(result.size).toBe("s");
  });

  test("falls back to built-in default when global default itself is undefined", () => {
    setComponentDefaults("button", {
      variant: undefined,
    });

    const result = createComponentConfig(
      { variant: "filled", size: "s" },
      { variant: undefined },
      "button",
    );

    expect(result.variant).toBe("filled");
    expect(result.size).toBe("s");
  });

  test("isolated = true skips global defaults even when userConfig passes undefined", () => {
    setComponentDefaults("button", { variant: "outlined" });

    const result = mergeComponentConfig(
      { variant: "filled" },
      { variant: undefined },
      "button",
      true,
    );

    expect(result.variant).toBe("filled");
  });

  test("explicit falsy values still override defaults", () => {
    const defaults = {
      disabled: true,
      count: 5,
      label: "Save",
      parent: "body" as string | null,
    };

    const result = createComponentConfig(
      defaults,
      {
        disabled: false,
        count: 0,
        label: "",
        parent: null,
      },
      "button",
    );

    expect(result.disabled).toBe(false);
    expect(result.count).toBe(0);
    expect(result.label).toBe("");
    expect(result.parent).toBeNull();
  });

  test("handles className/class fallback and leaves unknown undefined keys undefined", () => {
    const withDefaultClass = createComponentConfig(
      { className: "default-cls", variant: "filled" },
      { className: undefined, unknownOpt: undefined } as Record<string, unknown>,
      "button",
    );

    expect(withDefaultClass.className).toBe("default-cls");
    expect((withDefaultClass as Record<string, unknown>).unknownOpt).toBeUndefined();

    const withClassAlias = createComponentConfig<BaseComponentConfig>(
      { className: "default-cls" },
      { className: undefined, class: "alias-cls" },
      "button",
    );

    expect(withClassAlias.className).toBe("alias-cls");
    expect("class" in withClassAlias).toBe(false);

    const withNullClassName = createComponentConfig<BaseComponentConfig>(
      { className: "default-cls" },
      { className: null as unknown as string },
      "button",
    );
    expect(withNullClassName.className).toBeNull();

    const withNullClassAlias = createComponentConfig<BaseComponentConfig>(
      { className: "default-cls" },
      { class: null as unknown as string },
      "button",
    );
    expect(withNullClassAlias.className).toBeNull();
  });

  test("deferred menu does not reintroduce global default menu.on handlers", async () => {
    const globalSeen: string[] = [];
    const outerSeen: string[] = [];
    setComponentDefaults("menu", {
      on: {
        open: () => { globalSeen.push("open"); },
      },
    });

    const opener = document.createElement("button");
    document.body.append(opener);
    const menu = createDeferredMenu({
      opener,
      items: [{ id: "a", text: "Alpha" }],
      on: {
        open: () => { outerSeen.push("open"); },
      },
    });

    await menu.preload();
    menu.open();

    expect(outerSeen).toEqual(["open"]);
    expect(globalSeen).toEqual([]);

    menu.destroy();
    opener.remove();
  });

  test("public chip factory blocks untyped global chip.onSelected", () => {
    const leaked: unknown[] = [];
    setComponentDefaults("chip" as never, {
      onSelected: (chip: unknown) => { leaked.push(chip); },
    } as never);

    const chip = createFilterChip({ label: "Tag" });
    document.body.append(chip.element);
    chip.element.click();

    expect(leaked).toEqual([]);
    chip.destroy();
  });

  test("representative component config factories keep defaults on explicit undefined", () => {
    type ConfigFactory = (cfg: Record<string, unknown>) => Record<string, unknown>;
    const factories: Array<[string, ConfigFactory, Record<string, unknown>?]> = [
      ["badge", createBadgeConfig as unknown as ConfigFactory],
      ["bottom-app-bar", createBottomAppBarConfig as unknown as ConfigFactory],
      ["button", createButtonConfig as unknown as ConfigFactory],
      ["card", createCardConfig as unknown as ConfigFactory],
      ["datepicker", createDatepickerConfig as unknown as ConfigFactory],
      ["dialog", createDialogConfig as unknown as ConfigFactory],
      ["extended-fab", createExtendedFabConfig as unknown as ConfigFactory],
      ["menu", createMenuConfig as unknown as ConfigFactory, { opener: "#trigger" }],
      ["tabs", createTabsConfig as unknown as ConfigFactory],
      ["tab", createTabConfig as unknown as ConfigFactory],
      ["toolbar", createToolbarConfig as unknown as ConfigFactory],
      ["tooltip", createTooltipConfig as unknown as ConfigFactory],
      ["top-app-bar", createTopAppBarConfig as unknown as ConfigFactory],
    ];

    for (const [name, factory, seed = {}] of factories) {
      const baseline = factory({ ...seed });
      const keys = Object.keys(baseline).filter(
        (k) => k !== "componentName" && k !== "prefix" && !(k in seed) && baseline[k] !== undefined,
      );
      const undefInput: Record<string, unknown> = { ...seed };
      for (const k of keys) undefInput[k] = undefined;

      const actual = factory(undefInput);
      for (const k of keys) {
        expect(actual[k], `${name}.${k} should keep default`).toEqual(baseline[k]);
      }
    }
  });
});
