import type { AppBarComponent, AppBarConfig, TopAppBarType } from "../../src/components/top-app-bar/types";
import type { IconButtonComponent, IconButtonConfig } from "../../src/components/icon-button/types";
import type { Case } from "./measure";
import { fieldProperties, part, runFieldFixture } from "./field-fixture";

type Config = {
  type: TopAppBarType;
  direction: "ltr" | "rtl";
  scrolled?: boolean;
  noLeading?: boolean;
  keepHeight?: boolean;
  subtitle?: string;
  size?: "s" | "m" | "l";
  scope?: "with-subtitle";
  compat?: boolean;
  compatCss?: string;
  expressive?: "medium-flexible" | "large-flexible" | "subtitle" | "search";
};

const compatFile = Bun.file(new URL("../../dist/compat/3.16.css", import.meta.url));
const compatCss = await compatFile.exists() ? await compatFile.text() : undefined;

const mount: Case["mount"] = (mtrl, host, data) => {
  const { type, direction, scrolled, noLeading, keepHeight, expressive, compat, compatCss, subtitle } = data as Config;
  const page = window as Window & { measuredAppBar?: AppBarComponent };
  page.measuredAppBar?.destroy();
  document.documentElement.dir = direction;
  host.style.width = "min(624px,calc(100vw - 48px))";
  host.removeAttribute("data-material-compat");
  if (compat) {
    if (!compatCss) throw new Error("Build the 3.16 compatibility stylesheet before measuring app bars");
    const sheet = document.createElement("style");
    sheet.textContent = compatCss;
    host.dataset.materialCompat = "3.16";
    host.append(sheet);
  }
  const factory = mtrl.createAppBar as unknown as (config: AppBarConfig) => AppBarComponent;
  const iconButton = mtrl.createIconButton as unknown as (config: IconButtonConfig) => IconButtonComponent;
  const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
  const bar = factory({
    title: "Trips", type, subtitle,
    ...(expressive === "subtitle" ? { type: "medium-flexible", subtitle: "Details" } as const : {}),
    ...(expressive === "search" ? { search: true, type: "search" as TopAppBarType } : {}),
    ...(expressive === "medium-flexible" || expressive === "large-flexible" ? { type: expressive } : {}),
    scrollable: true, compressible: !keepHeight,
  });
  const place = (where: "leading" | "trailing", name: string) => {
    const button = iconButton({ ariaLabel: name, icon }).element;
    button.dataset.fixturePart = name;
    if (where === "leading") bar.addLeadingElement(button);
    else bar.addTrailingElement(button);
  };
  if (!noLeading) place("leading", "Back");
  place("trailing", "Search");
  place("trailing", "More");
  host.append(bar.element);
  if (scrolled) bar.setScrollState(true);
  page.measuredAppBar = bar;
};

const root = ".mtrl-top-app-bar";
const parts = [
  part("mediumFlexible", root+"--medium-flexible .mtrl-top-app-bar__content"),
  part("largeFlexible", root+"--large-flexible .mtrl-top-app-bar__content"),
  part("subtitle", root+"__subtitle:not([hidden])"), part("search", root+" input[type=search]"),
  part("root", root), part("leadingWrap", root+"__leading"), part("title", root+"__headline"),
  part("trailingWrap", root+"__trailing"),
  part("leading", "[data-fixture-part='Back']"), part("leadingIcon", "[data-fixture-part='Back'] svg"),
  part("leadingGlyph", "[data-fixture-part='Back'] svg path"),
  part("leadingTarget", "[data-fixture-part='Back']", "::after"),
  part("trailing", "[data-fixture-part='Search']"), part("trailingIcon", "[data-fixture-part='Search'] svg"),
  part("trailingGlyph", "[data-fixture-part='Search'] svg path"),
  part("lastTrailing", "[data-fixture-part='More']"),
  part("firstRow", root+"__row:first-child"), part("lastRow", root+"__row:last-child"),
];
const properties = [...fieldProperties, "textAlign", "justifyContent", "transitionDuration"];
const cases: Case[] = [];
for (const type of ["small","center","medium","large"] as const) {
  const add = (
    id: string, config: Partial<Config>, scheme: "light" | "dark" = "light", density = 0,
  ) => cases.push({
    id: `${type}/${id}`, config: { type, direction: "ltr", ...config } satisfies Config,
    mount, scheme, density, parts, properties,
  });
  for (const scheme of ["light", "dark"] as const) {
    add(`rest/${scheme}`, {}, scheme);
    add(`scrolled/${scheme}`, { scrolled: true }, scheme);
  }
  if (type === "small") {
    for (const expressive of ["medium-flexible", "large-flexible", "subtitle", "search"] as const) {
      add(expressive, { expressive, ...(expressive === "subtitle" && { scope: "with-subtitle" }) });
    }
  }
  add("rtl", { direction: "rtl" });
  add("no-leading", { noLeading: true });
  add("no-leading-rtl", { noLeading: true, direction: "rtl" });
  if (type === "medium" || type === "large") add("scrolled-keep-height", { scrolled: true, keepHeight: true });
  for (const density of [-1,-2,-3]) add(`density/${density}`, {}, "light", density);
}
for (const [size, width] of [["wide", 880], ["compact", 480]] as const) {
  for (const compat of [false, true]) {
    cases.push({
      id: `small/trailing-gap/${size}${compat ? "/compat-3.16" : ""}`,
      config: { type: "small", direction: "ltr", compat, ...(compat ? { compatCss } : {}) } satisfies Config,
      viewport: { width, height: 700 }, mount, parts, properties,
    });
  }
}
for (const [type, scrolled] of [["medium-flexible", true], ["large-flexible", false], ["large-flexible", true]] as const) {
  cases.push({
    id: `${type}/subtitle${scrolled ? "-scrolled" : ""}`,
    config: { type, direction: "ltr", subtitle: "Details", scrolled } satisfies Config,
    mount, parts, properties,
  });
}
// Exercise the native sizes with the subtitle option. Keep the real subtitle
// selector so the capture records its absence on a non-flexible layout.
for (const [type, size] of [["small", "s"], ["medium", "m"], ["large", "l"]] as const) {
  cases.push({
    id: `probe/${type}/native-subtitle`,
    config: { type, size, scope: "with-subtitle", direction: "ltr", subtitle: "Details" } satisfies Config,
    mount, parts, properties, stateProbe: { target: { selector: root + "__headline" } },
  });
}
// Some layouts omit the first optional part. The title exists in every
// fixture and supplies a stable rest witness to the probe.
const restWitness = { target: { selector: root + "__headline" } };
await runFieldFixture("top-app-bar", cases.map(entry => ({ ...entry, stateProbe: restWitness })), id => [
  "root", "title", "trailing", "trailingIcon", "lastTrailing",
  ...(id.includes("no-leading") ? [] : ["leading", "leadingIcon"]),
  ...(id.endsWith("native-subtitle") ? ["subtitle"] : []),
], true);
