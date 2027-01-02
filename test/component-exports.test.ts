// test/component-exports.test.ts
//
// `material/components/<name>` is public API like the root. Each index's
// export list is pinned, so a name joining or leaving a component subpath fails
// here until the fixture is regenerated (`bun run component-exports:update`)
// and the diff reviewed. 0.10.5 deprecated the internals the indexes leaked;
// 3.0.0 removes them, and the manifest lists each component subpath by name
// instead of a wildcard that also exposed the folders inside a component.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { componentNames, deferredNames, diffComponentExports, extraSubpaths, readComponentExports, readPinned } from "../scripts/component-exports";
import { readRootExports } from "../scripts/root-exports";

const ROOT = join(import.meta.dir, "..");
const now = readComponentExports();
const pkg = await Bun.file(join(ROOT, "package.json")).json();

/** What 0.10.5 deprecated on the component subpaths (PR 1, #359) */
const REMOVED = [
  "card:ExpandableFeature", "card:LoadingFeature", "card:SwipeableFeature", "card:withAPI", "card:withElevation",
  "card:withExpandable", "card:withLoading", "card:withSwipeable",
  "datepicker:DEFAULT_DATE_FORMAT",
  "switch:SupportingTextComponent", "switch:withSupportingText",
  "tabs:DividerConfig", "tabs:IndicatorComponent", "tabs:IndicatorFeatureConfig", "tabs:ScrollableComponent",
  "tabs:ScrollableConfig", "tabs:TabsManagementComponent", "tabs:TabsManagementConfig", "tabs:addScrollIndicators",
  "tabs:createTabIndicator", "tabs:createTabsState", "tabs:setupKeyboardNavigation", "tabs:updateTabPanels",
  "tabs:withDivider", "tabs:withIndicator", "tabs:withScrollable", "tabs:withTabsManagement",
];

describe("the component subpaths' exports", () => {
  test("match the pinned lists: an added or removed name fails until the fixture is regenerated", async () => {
    const changes = diffComponentExports(await readPinned(), now);
    expect(changes, `Run \`bun run component-exports:update\` if intended:\n${changes.join("\n")}`).toEqual([]);
  });

  test("the internals 0.10.5 deprecated are gone", () => {
    const present = REMOVED.filter((entry) => {
      const [component, name] = entry.split(":");
      return now[component!]?.some((e) => e.name === name);
    });
    expect(present).toEqual([]);
  });

  test("DEFAULT_DATE_FORMAT leaves the datepicker index but stays public in its constants", async () => {
    const constants = await import("../src/components/datepicker/constants");
    expect(constants.DEFAULT_DATE_FORMAT).toBe("MM/DD/YYYY");
  });

  test("only the canonical names: the old spellings are gone from their subpaths", () => {
    const names = (component: string) => now[component]?.map((e) => e.name) ?? [];
    for (const [component, old, to] of [["text-field", "TextfieldConfig", "TextFieldConfig"], ["text-field", "TextfieldComponent", "TextFieldComponent"],
      ["card", "CardSchema", "CardConfig"], ["top-app-bar", "TopAppBar", "TopAppBarComponent"], ["bottom-app-bar", "BottomAppBar", "BottomAppBarComponent"],
      ["text-field/constants", "TEXTFIELD_CLASSES", "TEXT_FIELD_CLASSES"]]) {
      expect(names(component!)).toContain(to);
      expect(names(component!)).not.toContain(old);
    }
  });

  // 3.0.0 removed the constants 0.10.0 had deprecated. Since 3.12 a public
  // name may be deprecated and remain available throughout 3.x: the fixture pins
  // which names are deprecated, so the change is deliberate and reviewed.
  test("the constants 0.10.0 deprecated are gone from every subpath", () => {
    const gone = ["checkbox:CHECKBOX_VARIANTS", "radios:RADIO_VARIANTS", "radios:RADIO_LABEL_POSITIONS", "radios:RADIO_SIZES",
      "radios:RADIO_CLASSES", "timepicker:TIMEPICKER_DIAL", "timepicker:TIMEPICKER_Z_INDEX", "timepicker:TIMEPICKER_CLASSES"];
    const present = gone.flatMap((entry) => {
      const [component, name] = entry.split(":");
      return [component!, `${component}/constants`].filter((key) => now[key]?.some((e) => e.name === name)).map((key) => `${key}:${name}`);
    });
    expect(present).toEqual([]);
  });

  test("every component's variant type is exported from its subpath and from the root, as a public variant option's type", () => {
    const root = new Set(readRootExports().map((e) => e.name));
    const declared = componentNames().flatMap((component) => ["types", "constants"].flatMap((module) => {
      const file = join(ROOT, `src/components/${component}/${module}.ts`);
      if (!existsSync(file)) return [];
      return [...readFileSync(file, "utf8").matchAll(/^export type ([A-Z][A-Za-z]*Variant)\b/gm)].map((m) => [component, m[1]!] as const);
    }));
    // 24 live variant types, plus the deprecated `DrawerVariant` alias.
    expect(declared.length).toBe(25);
    expect(declared.filter(([component, name]) => !now[component]?.some((e) => e.name === name)).map(([c, n]) => `${c}:${n}`)).toEqual([]);
    expect(declared.filter(([, name]) => !root.has(name)).map(([, n]) => `root:${n}`)).toEqual([]);
  }, 60_000);

  test("every /constants subpath is pinned beside its index", () => {
    const constants = Object.keys(now).filter((key) => key.endsWith("/constants"));
    expect(constants.length).toBeGreaterThan(30);
    for (const key of constants) expect(Object.keys(now)).toContain(key.slice(0, -"/constants".length));
    expect(now["button/constants"]?.map((e) => e.name)).toContain("BUTTON_VARIANTS");
  });

  test("the types public members are typed with stay public, and the documented tabs helper stays exported as deprecated", () => {
    const status = (component: string, name: string) => now[component]?.find((e) => e.name === name)?.status;
    expect([
      status("carousel", "SlidesAPI"), status("icon-button", "IconAPI"), status("icon-button", "ToggleManager"),
      status("tabs", "IndicatorConfig"),
      status("tabs", "ResponsiveConfig"), status("tabs", "TabIndicator"), status("datepicker", "CalendarAPI"),
    ]).toEqual(["public", "public", "public", "public", "public", "public", "public"]);
    // The helper an md3.io page still calls keeps working in 3.x; the
    // `responsive` option on createTabs replaces it, and the old name keeps working throughout 3.x.
    expect(status("tabs", "setupResponsiveBehavior")).toBe("deprecated");
  });

  test("a chip's set-only options are not on the public ChipConfig", async () => {
    const types = await Bun.file(join(ROOT, "src/components/chips/types.ts")).text();
    const chipConfig = types.slice(types.indexOf("export interface ChipConfig"), types.indexOf("\n}\n", types.indexOf("export interface ChipConfig")));
    expect(chipConfig).not.toMatch(/managedSelection|\bcell\b/);
    expect(now.chips?.map((e) => e.name)).not.toContain("ChipOptions");
  });
});

describe("the manifest lists each component subpath", () => {
  const keys = Object.keys(pkg.exports).filter((key) => key.startsWith("./components/"));
  const aliases = {
    "navigation-drawer": "drawer",
    "navigation-drawer/constants": "drawer/constants",
  } as const;

  test("both navigation drawer paths resolve to the same factory and constants", async () => {
    for (const [alias, target] of Object.entries(aliases)) {
      const entry = pkg.exports[`./components/${alias}`];
      expect(entry).toEqual(pkg.exports[`./components/${target}`]);
      const source = entry.import.replace("./dist/", "../src/").replace(/\.js$/, ".ts");
      const module = await import(source);
      if (alias === "navigation-drawer") {
        expect(module.createNavigationDrawer).toBe((await import("../src/components/drawer")).createNavigationDrawer);
      } else {
        expect(module).toBe(await import("../src/components/drawer/constants"));
      }
    }
  });

  test("no wildcard: a pattern would also expose the folders inside a component", () => {
    expect(keys.filter((key) => key.includes("*"))).toEqual([]);
  });

  test("one entry per component, one per component with constants and one per extra module, exactly", () => {
    const expected = componentNames().flatMap((name) => [
      `./components/${name}`,
      ...(existsSync(join(ROOT, `src/components/${name}/constants.ts`)) ? [`./components/${name}/constants`] : []),
    ]);
    const extra = [...extraSubpaths(), ...deferredNames()].map((name) => `./components/${name}`);
    const aliasKeys = Object.keys(aliases).map(name => `./components/${name}`);
    expect([...keys].sort()).toEqual([...expected, ...extra, ...aliasKeys].sort());
  });

  test("each entry points at the module it names", () => {
    const wrong = keys.filter((key) => {
      const name = key.slice("./components/".length);
      const inner = aliases[name as keyof typeof aliases] ?? name;
      const file = inner.endsWith("/constants") || inner.endsWith("/deferred") || extraSubpaths().includes(inner)
        ? `components/${inner}`
        : `components/${inner}/index`;
      const entry = pkg.exports[key];
      return entry.types !== `./dist/${file}.d.ts` || entry.import !== `./dist/${file}.js` || Object.keys(entry).length !== 2;
    });
    expect(wrong).toEqual([]);
  });
});
