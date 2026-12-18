#!/usr/bin/env bun
// scripts/check-menu-dense-padding.ts
/**
 * The dense menu's container and item insets, read at main and fixed here.
 *
 * m3.material.io/components/menus/guidelines, "Density": "On web only,
 * density levels control the spacing between elements. Increasing density
 * decreases the top and bottom padding." A dense vertical menu therefore
 * keeps its 4 px inline container padding; the item's ending padding is the
 * room for the trailing mark and must be logical, so the leading inset is the
 * same in both directions. Default targets reserve 48 px, denser rows
 * use their own bounds, and the submenu cue follows the local direction.
 *
 * The check drives the factory and the element, in LTR and RTL, on Chromium
 * and WebKit, at every row: the default and dense vertical menus, the dense
 * submenu, the dense grouped menu, the baseline dense menu, each with plain,
 * icon and checked items. It also holds the rows that must not move (default,
 * grouped, baseline dense in LTR) and measures the menu width and the label's
 * room with a long label, so a container that takes 8 px more is recorded as
 * the menu growing or the label losing the room.
 *
 *   bun run build && bun run scripts/check-menu-dense-padding.ts
 *   bun run build && bun run scripts/check-menu-dense-padding.ts --webkit
 */
import assert from "node:assert/strict";
import type { Page } from "playwright";

const icon = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>';
const longLabel = "A menu item label long enough to reach the maximum menu width";

interface Row {
  case: string;
  mode: "factory" | "element";
  dir: "ltr" | "rtl";
  padding: [string, string];
  itemInset: number;
  itemPad: [string, string];
  labelInset: number;
  labelTrailing: number;
  labelScroll: number;
  labelTextOverflow: string;
  iconInset: number | null;
  checkedLabelInset: number | null;
  groupInset: number | null;
  width: number;
  target: { width: number; rowHeight: number; edgesHit: boolean; pitch?: number };
  labelClient: number;
  activeRadii?: string[];
  /** The parent menu's submenu trigger, read beside the child surface. */
  trigger: {
    pad: [string, string];
    labelInset: number;
    labelTrailing: number;
    edgesHit: boolean;
    cue: { left: string; right: string; horizontalScale: number };
  } | null;
}

/** The factory surface the page exposes on `window.mtrl`. */
interface MenuHandle {
  element: HTMLElement;
  open: () => void;
  close: () => void;
  setSelected: (id: string | null) => void;
}

interface MtrlWindow {
  mtrl: { createMenu: (config: Record<string, unknown>) => MenuHandle };
}

interface Expected {
  padding: [string, string];
  itemInset: number;
  itemPad: [string, string];
  labelInset: number;
  iconInset: number | null;
  groupInset: number | null;
}

/** The published insets after the fix: logical leading values, both directions. */
const expected: Record<string, Expected> = {
  "vertical-default": { padding: ["4px", "4px"], itemInset: 4, itemPad: ["16px", "16px"], labelInset: 20, iconInset: null, groupInset: null },
  "vertical-default-marks": { padding: ["4px", "4px"], itemInset: 4, itemPad: ["16px", "16px"], labelInset: 20, iconInset: 20, groupInset: null },
  "vertical-dense": { padding: ["4px", "4px"], itemInset: 4, itemPad: ["12px", "32px"], labelInset: 16, iconInset: null, groupInset: null },
  "vertical-dense-marks": { padding: ["4px", "4px"], itemInset: 4, itemPad: ["12px", "32px"], labelInset: 16, iconInset: 16, groupInset: null },
  "vertical-dense-grouped": { padding: ["0px", "0px"], itemInset: 4, itemPad: ["12px", "32px"], labelInset: 16, iconInset: null, groupInset: 0 },
  "baseline-dense": { padding: ["0px", "0px"], itemInset: 0, itemPad: ["12px", "32px"], labelInset: 12, iconInset: null, groupInset: null },
  "baseline-dense-marks": { padding: ["0px", "0px"], itemInset: 0, itemPad: ["12px", "32px"], labelInset: 12, iconInset: 12, groupInset: null },
  "vertical-dense-submenu": { padding: ["4px", "4px"], itemInset: 4, itemPad: ["12px", "32px"], labelInset: 16, iconInset: null, groupInset: null },
};

const readRows = (page: Page, mode: "factory" | "element", dir: "ltr" | "rtl"): Promise<Row[]> =>
  page.evaluate(async ({ mode, dir, icon, longLabel }) => {
    const api = (window as unknown as MtrlWindow).mtrl;
    const doc = document;
    const settle = () => Promise.all([document.fonts.ready]).then(() =>
      new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    // Leave no dir attribute behind on the shared page when there was none.
    const previousDirection = doc.body.getAttribute("dir");
    doc.body.setAttribute("dir", dir);
    let serial = 0;
    const openerFor = (): HTMLButtonElement => {
      const opener = doc.createElement("button");
      opener.textContent = `Open ${serial++}`;
      opener.style.cssText = "position:fixed;inset-inline-start:0;inset-block-start:0;opacity:0;pointer-events:none";
      doc.body.append(opener);
      return opener;
    };
    const items = (kind: string): Array<Record<string, unknown>> => {
      switch (kind) {
        case "plain": return [{ id: "one", text: "One" }, { id: "two", text: "Two" }, { id: "three", text: "Three" }];
        case "marks": return [{ id: "one", text: "One" }, { id: "two", text: "Two", icon }, { id: "three", text: "Three" }];
        case "grouped": return [
          { id: "one", text: "One" }, { id: "two", text: "Two" }, { type: "gap" },
          { id: "three", text: "Three" }, { id: "four", text: "Four" },
        ];
        case "wide": return [{ id: "one", text: longLabel }, { id: "two", text: "Two" }];
        default: throw new Error(kind);
      }
    };
    const elementHost = (kind: string): HTMLElement => {
      const host = doc.createElement("m-menu");
      const append = (kindName: string, parent: Element) => {
        for (const item of items(kindName)) {
          if (item.type === "gap") {
            const gap = doc.createElement("m-menu-item");
            gap.setAttribute("gap", "");
            parent.append(gap);
            continue;
          }
          const child = doc.createElement("m-menu-item");
          child.setAttribute("value", String(item.id));
          child.setAttribute("label", String(item.text));
          if (item.icon) child.setAttribute("icon", String(item.icon));
          parent.append(child);
        }
      };
      append(kind, host);
      return host;
    };
    const open = async (entry: { attributes: Record<string, string>; config: Record<string, unknown>; kind: string }) => {
      if (mode === "factory") {
        const menu = api.createMenu({ opener: openerFor(), items: items(entry.kind), ...entry.config });
        menu.open();
        await settle();
        // The reveal animates the surface's height; read the settled layout.
        await new Promise(resolve => setTimeout(resolve, 400));
        menu.setSelected("one");
        await settle();
        return { surface: menu.element as HTMLElement, close: () => menu.close() };
      }
      const host = elementHost(entry.kind);
      for (const [name, value] of Object.entries(entry.attributes)) host.setAttribute(name, value);
      const opener = openerFor();
      host.setAttribute("anchor", opener.id = `dense-opener-${serial}`);
      doc.body.append(host);
      await customElements.whenDefined("m-menu");
      await settle();
      (host as unknown as { show: () => void }).show();
      await settle();
      // The reveal animates the surface's height; read the settled layout.
      await new Promise(resolve => setTimeout(resolve, 400));
      const component = (host as unknown as { component: { element: HTMLElement; close: () => void; setSelected: (id: string | null) => void } }).component;
      component.setSelected("one");
      await settle();
      return { surface: component.element, close: () => component.close() };
    };
    const inset = (x: number, c: DOMRect) => dir === "ltr" ? x - c.left : c.right - x;
    const round = (value: number) => Math.round(value * 100) / 100;
    const read = (surface: HTMLElement, name: string): Row => {
      const c = surface.getBoundingClientRect();
      const style = getComputedStyle(surface);
      const [item, neighbour] = surface.querySelectorAll<HTMLElement>(".mtrl-menu__item");
      const itemBox = item.getBoundingClientRect();
      const root = item.getRootNode() as Document | ShadowRoot;
      const edgesHit = [item, neighbour].every(row => {
        const box = row.getBoundingClientRect();
        const target = row.querySelector(".mtrl-menu__item-target");
        if (box.height < 48 && (target?.getBoundingClientRect().height ?? 0) < 48) return false;
        // Probe one pixel inside each edge so rounding cannot pick the next row.
        return [-23, 23].every(offset => row.contains(root.elementFromPoint(
          box.left + box.width / 2, box.top + box.height / 2 + offset,
        )));
      });
      const itemStyle = getComputedStyle(item);
      const label = item.querySelector<HTMLElement>(".mtrl-menu__item-text")!;
      const labelBox = label.getBoundingClientRect();
      const iconBox = surface.querySelector<HTMLElement>(".mtrl-menu__item-icon")?.getBoundingClientRect();
      const selected = surface.querySelector<HTMLElement>('.mtrl-menu__item--selected[data-id="one"]');
      const selectedLabel = selected?.querySelector<HTMLElement>(".mtrl-menu__item-text")?.getBoundingClientRect();
      const group = surface.querySelector<HTMLElement>(".mtrl-menu__group");
      return {
        case: name, mode, dir,
        padding: [style.paddingInlineStart, style.paddingInlineEnd],
        itemInset: round(inset(dir === "ltr" ? itemBox.left : itemBox.right, c)),
        itemPad: [itemStyle.paddingInlineStart, itemStyle.paddingInlineEnd],
        labelInset: round(inset(dir === "ltr" ? labelBox.left : labelBox.right, c)),
        labelTrailing: round(dir === "ltr" ? itemBox.right - labelBox.right : labelBox.left - itemBox.left),
        labelScroll: label.scrollWidth,
        labelTextOverflow: getComputedStyle(label).textOverflow,
        iconInset: iconBox ? round(inset(dir === "ltr" ? iconBox.left : iconBox.right, c)) : null,
        checkedLabelInset: selectedLabel ? round(inset(dir === "ltr" ? selectedLabel.left : selectedLabel.right, c)) : null,
        groupInset: group ? round(inset(dir === "ltr" ? group.getBoundingClientRect().left : group.getBoundingClientRect().right, c)) : null,
        width: round(c.width),
        target: {
          width: round(itemBox.width), rowHeight: round(itemBox.height), edgesHit,
          pitch: round(neighbour.getBoundingClientRect().top - itemBox.top),
        },
        labelClient: label.clientWidth,
        trigger: null,
      };
    };

    const cases: Array<{ name: string; kind: string; config: Record<string, unknown>; attributes: Record<string, string> }> = [
      { name: "vertical-default", kind: "plain", config: {}, attributes: {} },
      { name: "vertical-default-marks", kind: "marks", config: {}, attributes: {} },
      { name: "vertical-default-grouped", kind: "grouped", config: {}, attributes: {} },
      { name: "vertical-density-3", kind: "plain", config: { density: -3 }, attributes: { density: "-3" } },
      { name: "baseline-density-3", kind: "plain", config: { variant: "baseline", density: -3 }, attributes: { variant: "baseline", density: "-3" } },
      { name: "vertical-dense", kind: "plain", config: { dense: true }, attributes: { dense: "" } },
      { name: "vertical-dense-marks", kind: "marks", config: { dense: true }, attributes: { dense: "" } },
      { name: "vertical-dense-grouped", kind: "grouped", config: { dense: true }, attributes: { dense: "" } },
      { name: "baseline-dense", kind: "plain", config: { variant: "baseline", dense: true }, attributes: { variant: "baseline", dense: "" } },
      { name: "baseline-dense-marks", kind: "marks", config: { variant: "baseline", dense: true }, attributes: { variant: "baseline", dense: "" } },
      { name: "vertical-dense-wide", kind: "wide", config: { dense: true }, attributes: { dense: "" } },
    ];
    const rows: Row[] = [];
    for (const entry of cases) {
      const opened = await open(entry);
      rows.push(read(opened.surface, entry.name));
      opened.close();
      await settle();
    }
    doc.body.querySelectorAll("m-menu").forEach(host => host.remove());
    if (previousDirection === null) doc.body.removeAttribute("dir");
    else doc.body.setAttribute("dir", previousDirection);
    return rows;
  }, { mode, dir, icon, longLabel });

/** Opens the submenu with a real pointer and reads the second surface. */
const readSubmenu = async (
  page: Page, mode: "factory" | "element", dir: "ltr" | "rtl", dense = true,
): Promise<Row> => {
  const point = await page.evaluate(async ({ mode, dir, dense }) => {
    const api = (window as unknown as MtrlWindow).mtrl;
    const doc = document;
    const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    (window as unknown as { __submenuPreviousDir?: string | null }).__submenuPreviousDir = doc.body.getAttribute("dir");
    doc.body.setAttribute("dir", dir);
    const opener = doc.createElement("button");
    opener.textContent = "Submenu opener";
    opener.style.cssText = "position:fixed;inset-inline-start:0;inset-block-start:0;opacity:0;pointer-events:none";
    doc.body.append(opener);
    let surface: HTMLElement;
    let close: () => void;
    if (mode === "factory") {
      const menu = api.createMenu({
        opener, dense,
        items: [
          { id: "one", text: "One" },
          { id: "more", text: "More", hasSubmenu: true, submenu: [{ id: "child", text: "Child" }, { id: "other", text: "Other" }] },
        ],
      });
      menu.open();
      await new Promise(resolve => setTimeout(resolve, 400));
      surface = menu.element;
      close = () => menu.close();
    } else {
      const host = doc.createElement("m-menu");
      host.toggleAttribute("dense", dense);
      host.setAttribute("anchor", opener.id = "dense-submenu-opener");
      const one = doc.createElement("m-menu-item");
      one.setAttribute("value", "one");
      one.setAttribute("label", "One");
      const more = doc.createElement("m-menu-item");
      more.setAttribute("value", "more");
      more.setAttribute("label", "More");
      const child = doc.createElement("m-menu-item");
      child.setAttribute("value", "child");
      child.setAttribute("label", "Child");
      more.append(child);
      host.append(one, more);
      doc.body.append(host);
      await customElements.whenDefined("m-menu");
      await settle();
      (host as unknown as { show: () => void }).show();
      await new Promise(resolve => setTimeout(resolve, 400));
      const component = (host as unknown as { component: { element: HTMLElement; close: () => void } }).component;
      surface = component.element;
      close = () => component.close();
    }
    const moreItem = Array.from(surface.querySelectorAll<HTMLElement>(".mtrl-menu__item")).find(node => node.textContent?.includes("More"))!;
    const box = moreItem.getBoundingClientRect();
    // The trigger's own room for the arrow: the label is the second child of
    // the item, and the ending padding carries the 36 px the arrow sits in.
    const itemStyle = getComputedStyle(moreItem);
    const labelBox = moreItem.querySelector(".mtrl-menu__item-text")!.getBoundingClientRect();
    const cue = getComputedStyle(moreItem, "::after");
    const trigger = {
      cue: { left: cue.left, right: cue.right, horizontalScale: new DOMMatrixReadOnly(cue.transform).a },
      edgesHit: [-23, 23].every(offset => moreItem.contains(
        (moreItem.getRootNode() as Document | ShadowRoot).elementFromPoint(
          box.left + box.width / 2, box.top + box.height / 2 + offset),
      )),
      pad: [itemStyle.paddingInlineStart, itemStyle.paddingInlineEnd],
      labelInset: Math.round((dir === "ltr" ? labelBox.left - box.left : box.right - labelBox.right) * 100) / 100,
      labelTrailing: Math.round((dir === "ltr" ? box.right - labelBox.right : labelBox.left - box.left) * 100) / 100,
    };
    (window as unknown as { __firstSurface?: HTMLElement }).__firstSurface = surface;
    (window as unknown as { __closeSubmenuMenu?: () => void }).__closeSubmenuMenu = () => {
      close();
      opener.remove();
      document.body.querySelectorAll("m-menu").forEach(host => host.remove());
    };
    return { x: box.left + box.width / 2, y: box.top + box.height / 2, trigger };
  }, { mode, dir, dense });
  if (!dense && point.trigger.edgesHit) await page.mouse.click(point.x, point.y - 23);
  else await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(350);
  const row = await page.evaluate(async ({ dir }) => {
    const doc = document;
    const roots = [doc, ...Array.from(doc.querySelectorAll("m-menu")).map(host => host.shadowRoot).filter((root): root is ShadowRoot => root !== null)];
    const surfaces = () => roots.flatMap(root => Array.from(root.querySelectorAll<HTMLElement>(".mtrl-menu")));
    const first = (window as unknown as { __firstSurface?: HTMLElement }).__firstSurface;
    let submenu: HTMLElement | null = null;
    const deadline = performance.now() + 3000;
    while (!submenu && performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      submenu = surfaces().find(surface => surface !== first && surface.className.includes("mtrl-menu--visible")) ?? null;
    }
    if (!submenu) throw new Error("the dense submenu did not open");
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.all(submenu.getAnimations().map(animation => animation.finished));
    const inset = (x: number, c: DOMRect) => dir === "ltr" ? x - c.left : c.right - x;
    const round = (value: number) => Math.round(value * 100) / 100;
    const c = submenu.getBoundingClientRect();
    const style = getComputedStyle(submenu);
    const item = submenu.querySelector<HTMLElement>(".mtrl-menu__item")!;
    const itemBox = item.getBoundingClientRect();
    const itemStyle = getComputedStyle(item);
    const label = item.querySelector<HTMLElement>(".mtrl-menu__item-text")!;
    const labelBox = label.getBoundingClientRect();
    const row = {
      case: "vertical-dense-submenu", mode: "factory", dir,
      activeRadii: [style.borderTopLeftRadius, style.borderTopRightRadius,
        style.borderBottomRightRadius, style.borderBottomLeftRadius],
      padding: [style.paddingInlineStart, style.paddingInlineEnd] as [string, string],
      itemInset: round(inset(dir === "ltr" ? itemBox.left : itemBox.right, c)),
      itemPad: [itemStyle.paddingInlineStart, itemStyle.paddingInlineEnd] as [string, string],
      labelInset: round(inset(dir === "ltr" ? labelBox.left : labelBox.right, c)),
      labelTrailing: round(dir === "ltr" ? itemBox.right - labelBox.right : labelBox.left - itemBox.left),
      labelScroll: label.scrollWidth,
      labelTextOverflow: getComputedStyle(label).textOverflow,
      iconInset: null, checkedLabelInset: null, groupInset: null,
      width: round(c.width),
      target: {
          width: round(itemBox.width), rowHeight: round(itemBox.height),
          edgesHit: [-23, 23].every(offset => item.contains(
            (item.getRootNode() as Document | ShadowRoot).elementFromPoint(
              itemBox.left + itemBox.width / 2, itemBox.top + itemBox.height / 2 + offset),
          )),
      },
      labelClient: label.clientWidth,
      trigger: null,
    };
    (window as unknown as { __closeSubmenuMenu?: () => void }).__closeSubmenuMenu?.();
    const previous = (window as unknown as { __submenuPreviousDir?: string | null }).__submenuPreviousDir;
    if (previous === null || previous === undefined) document.body.removeAttribute("dir");
    else document.body.setAttribute("dir", previous);
    return row;
  }, { dir });
  return { ...row, mode, dir, trigger: point.trigger } as Row;
};

export async function checkMenuDensePadding(page: Page, webkit: boolean, check: (name: string) => void): Promise<void> {
  await page.waitForFunction(() => "ready" in window && (window as unknown as { ready?: boolean }).ready === true);
  const rows: Row[] = [];
  for (const mode of ["factory", "element"] as const) {
    for (const dir of ["ltr", "rtl"] as const) {
      rows.push(...await readRows(page, mode, dir));
      rows.push(await readSubmenu(page, mode, dir));
    }
  }
  const root = page.locator("html");
  const documentDirection = await root.getAttribute("dir");
  await root.evaluate(element => element.setAttribute("dir", "rtl"));
  try {
    // The local LTR menu must win over the more distant RTL document.
    const localLtr = await readSubmenu(page, "factory", "ltr", false);
    rows.push({ ...localLtr, case: "local-ltr-submenu" });
  } finally {
    await root.evaluate((element, dir) => {
      if (dir === null) element.removeAttribute("dir");
      else element.setAttribute("dir", dir);
    }, documentDirection);
  }
  const origins = await page.evaluate(() => {
    const rtl = document.createElement("section");
    rtl.dir = "rtl";
    const surface = document.createElement("div");
    surface.className = "mtrl-menu";
    surface.style.cssText = "width:112px;height:80px;";
    rtl.append(surface);
    document.body.append(rtl);
    const origin = () => getComputedStyle(surface).transformOrigin;
    const rtlBelow = origin();
    surface.classList.add("mtrl-menu--ltr");
    const ltrBelow = origin();
    surface.classList.add("mtrl-menu--position-top");
    const ltrAbove = origin();
    surface.classList.remove("mtrl-menu--ltr");
    const rtlAbove = origin();
    rtl.remove();
    return { rtlBelow, ltrBelow, ltrAbove, rtlAbove };
  });
  assert.deepEqual(origins, {
    rtlBelow: "112px 0px", ltrBelow: "56px 0px", ltrAbove: "56px 80px", rtlAbove: "112px 80px",
  }, "CSS transform origins follow each surface's direction");
  const engine = webkit ? "webkit" : "chromium";
  const problems: string[] = [];
  for (const row of rows) {
    const at = `${engine} ${row.mode} ${row.dir} ${row.case}`;
    if (!row.trigger && row.checkedLabelInset === null) {
      problems.push(`${at}: the selected item has no label`);
    }
    const defaultDensity = row.case.startsWith("vertical-default") || row.case === "local-ltr-submenu";
    if (row.target.width < 48 || row.target.edgesHit !== defaultDensity) {
      problems.push(`${at}: hit near both 48 px edges is ${row.target.edgesHit}, expected ${defaultDensity}`);
    }
    const visualHeight = defaultDensity ? 44 : row.case === "baseline-density-3" ? 36 : 32;
    const pitch = defaultDensity ? 48 : visualHeight + (row.case.startsWith("baseline") ? 0 : 2);
    if (row.target.pitch !== undefined && row.target.pitch !== pitch) {
      problems.push(`${at}: row pitch ${row.target.pitch}, expected ${pitch}`);
    }
    if (row.target.rowHeight !== visualHeight) {
      problems.push(`${at}: visual height ${row.target.rowHeight}, expected ${visualHeight}`);
    }
    if (row.trigger) {
      const { left, right, horizontalScale } = row.trigger.cue;
      const inset = row.dir === "rtl" ? left : right;
      const opposite = row.dir === "rtl" ? right : left;
      const scale = row.dir === "rtl" ? -1 : 1;
      if (inset !== "12px" || opposite === "12px" || horizontalScale !== scale) {
        problems.push(`${at}: cue left ${left}, right ${right}, horizontal scale ${horizontalScale}; expected inline-end and scale ${scale}`);
      }
      if (row.trigger.edgesHit !== defaultDensity) {
        problems.push(`${at}: submenu trigger hit near both 48 px edges is ${row.trigger.edgesHit}, expected ${defaultDensity}`);
      }
    }
    const want = expected[row.case];
    if (!want) continue;
    if (JSON.stringify(row.padding) !== JSON.stringify(want.padding)) problems.push(`${at}: container inline padding ${row.padding.join("/")} not ${want.padding.join("/")}`);
    if (row.itemInset !== want.itemInset) problems.push(`${at}: item inset ${row.itemInset} not ${want.itemInset}`);
    if (JSON.stringify(row.itemPad) !== JSON.stringify(want.itemPad)) problems.push(`${at}: item inline padding ${row.itemPad.join("/")} not ${want.itemPad.join("/")}`);
    if (row.labelInset !== want.labelInset) problems.push(`${at}: label inset ${row.labelInset} not ${want.labelInset}`);
    if (row.checkedLabelInset !== null && row.checkedLabelInset !== want.labelInset) problems.push(`${at}: checked item label inset ${row.checkedLabelInset} not ${want.labelInset}`);
    if (row.iconInset !== want.iconInset) problems.push(`${at}: icon inset ${row.iconInset} not ${want.iconInset}`);
    if (row.groupInset !== want.groupInset) problems.push(`${at}: group inset ${row.groupInset} not ${want.groupInset}`);
    // The trigger whose arrow sits in the 36 px end padding: the label keeps
    // its 12 px start and 36 px trailing room in both directions, or the label
    // slides over the arrow.
    if (row.case === "vertical-dense-submenu") {
      if (!row.activeRadii || row.activeRadii.some(radius => radius !== "16px")) {
        problems.push(`${at}: active submenu corners ${row.activeRadii?.join("/")} expected 16px`);
      }
      const trigger = row.trigger;
      if (!trigger) problems.push(`${at}: the trigger was not read`);
      else {
        if (JSON.stringify(trigger.pad) !== JSON.stringify(["12px", "36px"])) problems.push(`${at}: trigger inline padding ${trigger.pad.join("/")} not 12/36`);
        if (trigger.labelInset !== 12) problems.push(`${at}: trigger label leading ${trigger.labelInset} not 12`);
        if (trigger.labelTrailing !== 36) problems.push(`${at}: trigger label trailing room ${trigger.labelTrailing} not 36`);
      }
    }
    check(`menu dense padding ${at}`);
  }
  // The long label: the menu takes the room it needs up to its 280 px maximum,
  // stays one line and truncates the label with an ellipsis there.
  for (const row of rows.filter(entry => entry.case === "vertical-dense-wide")) {
    const at = `${engine} ${row.mode} ${row.dir} wide label`;
    if (row.width !== 280) problems.push(`${at}: the long label reaches the 280 px cap, got ${row.width}`);
    if (!(row.labelScroll > row.labelClient)) problems.push(`${at}: the label overflows its box (${row.labelScroll} > ${row.labelClient})`);
    if (row.labelTextOverflow !== "ellipsis") problems.push(`${at}: text-overflow is ${row.labelTextOverflow}, expected ellipsis`);
    check(`menu dense padding ${at}: ${row.width} px menu, ${row.labelClient} px label, one line`);
  }
  assert.deepEqual(problems, [], `${engine}: menu targets, insets and submenu cues match the documented behaviour`);
  console.log(`${engine}: ${rows.length} menu readings match target, inset and submenu cue expectations`);
}
