import { afterEach, describe, expect, test } from "bun:test";
import {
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

describe("mergeComponentConfig — explicit undefined keeps defaults (#1458)", () => {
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

    const withClassAlias = createComponentConfig(
      { className: "default-cls" },
      { className: undefined, class: "alias-cls" },
      "button",
    );

    expect(withClassAlias.className).toBe("alias-cls");
    expect("class" in withClassAlias).toBe(false);
  });

  test("representative component config factories keep defaults on explicit undefined", () => {
    const factories: Array<[string, (cfg: Record<string, unknown>) => Record<string, unknown>, Record<string, unknown>?]> = [
      ["badge", createBadgeConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["bottom-app-bar", createBottomAppBarConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["button", createButtonConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["card", createCardConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["datepicker", createDatepickerConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["dialog", createDialogConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["extended-fab", createExtendedFabConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["menu", createMenuConfig as (c: Record<string, unknown>) => Record<string, unknown>, { opener: "#trigger" }],
      ["tabs", createTabsConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["tab", createTabConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["toolbar", createToolbarConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["tooltip", createTooltipConfig as (c: Record<string, unknown>) => Record<string, unknown>],
      ["top-app-bar", createTopAppBarConfig as (c: Record<string, unknown>) => Record<string, unknown>],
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
