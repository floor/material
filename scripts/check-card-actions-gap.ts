#!/usr/bin/env bun
// scripts/check-card-actions-gap.ts
/**
 * The card actions row: its gap belongs to the container, so it reaches the
 * element's slotted children.
 *
 * `.mtrl-card__actions` spaced its children with margins on `> *`. In the
 * element the only child is the `display:contents` slot, so the margins
 * reached nothing (gap 0, 8 px to the edge instead of 16 px). Vue assigns
 * the slot directly, so the plain element case is its shape; React, Solid
 * and Svelte put the slotted children in a `display:contents` span, which
 * the span case models. The check drives the factory, the plain element and
 * the span form through the rows the brief lists: one, two and three
 * actions, every alignment, narrow wrapping, the vertical and full-bleed
 * factory variants, a clickable promoted card and a density level, LTR and
 * RTL, Chromium and WebKit. The factory's own numbers must not move.
 *
 * m3.material.io/components/cards/specs, "Measurements": left/right padding
 * 16dp, which is the edge distance the actions row keeps. The page gives no
 * actions-region measurement of its own.
 *
 *   bun run build && bun run scripts/check-card-actions-gap.ts
 *   bun run build && bun run scripts/check-card-actions-gap.ts --webkit
 */
import assert from "node:assert/strict";
import type { Page } from "playwright";

interface Row {
  case: string;
  dir: "ltr" | "rtl";
  leading: number;
  trailing: number;
  gaps: number[];
  rowLeading: number[];
  rows: number;
  rowGap: number;
  vertical: boolean;
  top: number;
  bottom: number;
}

/** The factories the fixture page exposes on `window.mtrl`. */
interface MtrlWindow {
  mtrl: {
    createCard: (config: Record<string, unknown>) => { element: HTMLElement; destroy: () => void; setActions: (actions: HTMLElement) => void };
    createCardActions: (config: Record<string, unknown>) => HTMLElement;
  };
}

const readRows = (page: Page, dir: "ltr" | "rtl"): Promise<Row[]> =>
  page.evaluate(async (dir) => {
    const doc = document;
    const api = (window as unknown as MtrlWindow).mtrl;
    const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    // Leave no dir attribute behind on the shared page when there was none.
    const previous = doc.body.getAttribute("dir");
    doc.body.setAttribute("dir", dir);
    const rows: Row[] = [];
    const button = (): HTMLButtonElement => {
      const node = doc.createElement("button");
      node.textContent = "Action";
      node.style.cssText = "min-width:60px;height:24px";
      return node;
    };
    const read = (name: string, card: HTMLElement): Row => {
      const surface = card.shadowRoot ?? card;
      const actions = surface.querySelector<HTMLElement>(".mtrl-card__actions")!;
      const box = actions.getBoundingClientRect();
      const rects = [...card.querySelectorAll("button")].map(node => node.getBoundingClientRect());
      const rtl = getComputedStyle(card).direction === "rtl";
      const tops = [...new Set(rects.map(rect => Math.round(rect.top)))].sort((a, b) => a - b);
      const firstRow = rects.filter(rect => Math.round(rect.top) === tops[0]);
      const gapRows = tops.slice(1).map((top, index) => {
        const above = rects.filter(rect => Math.round(rect.top) === tops[index]);
        const below = rects.filter(rect => Math.round(rect.top) === top);
        return Math.round(Math.min(...below.map(rect => rect.top)) - Math.max(...above.map(rect => rect.bottom)));
      });
      const sorted = [...rects].sort((a, b) => a.top - b.top || (rtl ? b.left - a.left : a.left - b.left));
      const gaps = sorted.slice(1).map((rect, index) => {
        const previousRect = sorted[index]!;
        if (Math.round(rect.top) !== Math.round(previousRect.top)) return Number.NaN;
        return Math.round(rtl ? previousRect.left - rect.right : rect.left - previousRect.right);
      }).filter(value => !Number.isNaN(value));
      const trailingLast = rtl
        ? firstRow.reduce((best, rect) => rect.left < best.left ? rect : best, firstRow[0]!)
        : firstRow.reduce((best, rect) => rect.right > best.right ? rect : best, firstRow[0]!);
      const rowLeading = tops.map(top => {
        const inRow = rects.filter(rect => Math.round(rect.top) === top)
          .sort((a, b) => rtl ? b.left - a.left : a.left - b.left);
        const first = inRow[0]!;
        return Math.round(rtl ? box.right - first.right : first.left - box.left);
      });
      return {
        case: name, dir,
        leading: rowLeading[0]!,
        trailing: Math.round(rtl ? trailingLast.left - box.left : box.right - trailingLast.right),
        gaps,
        rowLeading,
        rows: tops.length,
        rowGap: gapRows.length === 1 ? gapRows[0]! : 0,
        vertical: getComputedStyle(actions).flexDirection === "column",
        top: Math.round(tops[0]! - box.top),
        bottom: Math.round(box.bottom - Math.max(...rects.map(rect => rect.bottom))),
      };
    };
    const frame = (width?: number): HTMLElement => {
      const element = doc.createElement("div");
      if (width) element.style.width = `${width}px`;
      doc.body.append(element);
      return element;
    };
    const factory = async (name: string, config: Record<string, unknown>, count: number, width = 360) => {
      const parent = frame(width);
      const card = api.createCard({});
      card.element.style.width = `${width}px`;
      const actions = api.createCardActions(config);
      actions.append(...Array.from({ length: count }, () => button()));
      card.setActions(actions);
      parent.append(card.element);
      await settle();
      rows.push(read(name, card.element));
      card.destroy();
      parent.remove();
    };
    const element = async (name: string, count: number, options: { wrapped?: boolean; align?: string; clickable?: boolean; width?: number; density?: string } = {}) => {
      const parent = frame(options.width ?? 360);
      const card = doc.createElement("m-card");
      card.style.width = `${options.width ?? 360}px`;
      if (options.align) card.setAttribute("actions-align", options.align);
      if (options.clickable) { card.setAttribute("clickable", ""); card.setAttribute("promote-child-actions", ""); }
      if (options.density) card.style.setProperty("--mtrl-density", options.density);
      if (options.wrapped) {
        const span = doc.createElement("span");
        span.slot = "actions";
        span.style.display = "contents";
        span.append(...Array.from({ length: count }, () => button()));
        card.append(span);
      } else {
        for (let index = 0; index < count; index += 1) {
          const node = button();
          node.slot = "actions";
          card.append(node);
        }
      }
      parent.append(card);
      await settle();
      await settle();
      rows.push(read(name, card));
      parent.remove();
    };
    // Factory: the reference the element has to match.
    await factory("factory 1", { align: "end" }, 1);
    await factory("factory 2", { align: "end" }, 2);
    await factory("factory 3", { align: "end" }, 3);
    await factory("factory vertical", { vertical: true, align: "end" }, 2);
    await factory("factory full-bleed", { fullBleed: true }, 2);
    await factory("factory narrow", { align: "end" }, 3, 160);
    // Element and the wrappers' span form.
    for (const count of [1, 2, 3]) await element(`element ${count}`, count);
    await element("element-span 2", 2, { wrapped: true });
    for (const align of ["start", "center", "end", "space-between"] as const) await element(`element ${align}`, 2, { align });
    await element("element clickable", 2, { clickable: true });
    await element("element density", 2, { density: "-3" });
    await element("element narrow", 3, { width: 160 });
    if (previous === null) doc.body.removeAttribute("dir");
    else doc.body.setAttribute("dir", previous);
    return rows;
  }, dir);

export async function checkCardActionsGap(page: Page, webkit: boolean, check: (name: string) => void): Promise<void> {
  await page.waitForFunction(() => "ready" in window && (window as unknown as { ready?: boolean }).ready === true);
  const rows: Row[] = [];
  for (const dir of ["ltr", "rtl"] as const) rows.push(...await readRows(page, dir));
  const engine = webkit ? "webkit" : "chromium";
  const problems: string[] = [];
  for (const row of rows) {
    const at = `${engine} ${row.dir} ${row.case}`;
    if (row.case === "factory full-bleed") {
      // Main's numbers: the RTL child margins survive the full-bleed reset.
      const wantEdges = row.dir === "ltr" ? [0, 0] : [8, 8];
      const wantGap = row.dir === "ltr" ? 0 : 8;
      if (row.leading !== wantEdges[0] || row.trailing !== wantEdges[1]) problems.push(`${at}: full-bleed edges ${row.leading}/${row.trailing} not ${wantEdges.join("/")}`);
      if (row.gaps.some(gap => gap !== wantGap)) problems.push(`${at}: full-bleed gap ${row.gaps.join("/")} not ${wantGap}`);
    } else if (row.case === "factory vertical") {
      // The factory keeps its own geometry byte for byte: the child margins'
      // asymmetry is its own fault, tracked apart from the element's row.
      if (row.top !== 16 || row.bottom !== 16) problems.push(`${at}: vertical edges ${row.top}/${row.bottom} not 16/16`);
      if (row.leading !== 16 || row.trailing !== 0) problems.push(`${at}: vertical inline edges ${row.leading}/${row.trailing} not the factory's 16/0`);
      if (!row.vertical) problems.push(`${at}: actions are not a column`);
      if (row.rowGap !== 8) problems.push(`${at}: vertical row gap ${row.rowGap} not 8`);
      const wantRows = row.dir === "ltr" ? [16, 8] : [16, 12];
      if (JSON.stringify(row.rowLeading) !== JSON.stringify(wantRows)) problems.push(`${at}: vertical row insets ${row.rowLeading.join("/")} not ${wantRows.join("/")}`);
    } else if (row.case === "factory narrow") {
      // A wrapped factory row keeps its own first-item insets: 8 px padding
      // plus the 8 px first-child margin, then the 4 px margin on later rows.
      if (row.rows !== 2) problems.push(`${at}: three actions wrap to 2 rows, got ${row.rows}`);
      if (row.leading !== 20 || row.trailing !== 12) problems.push(`${at}: wrapped factory edges ${row.leading}/${row.trailing} not 20/12`);
      if (JSON.stringify(row.rowLeading) !== JSON.stringify([20, 84])) problems.push(`${at}: wrapped factory row insets ${row.rowLeading.join("/")} not 20/84`);
      if (row.rowGap !== 0) problems.push(`${at}: wrapped factory rows sit ${row.rowGap} px apart, not 0`);
      if (row.gaps.some(gap => gap !== 8)) problems.push(`${at}: wrapped factory row gap ${row.gaps.join("/")} not 8`);
    } else if (row.case === "element narrow") {
      if (row.rows !== 2) problems.push(`${at}: three actions wrap to 2 rows, got ${row.rows}`);
      if (row.leading !== 16 || row.trailing !== 16) problems.push(`${at}: wrapped element edges ${row.leading}/${row.trailing} not 16/16`);
      if (JSON.stringify(row.rowLeading) !== JSON.stringify([16, 84])) problems.push(`${at}: wrapped element row insets ${row.rowLeading.join("/")} not 16/84`);
      if (row.rowGap !== 0) problems.push(`${at}: wrapped rows sit ${row.rowGap} px apart, the factory's 0`);
      if (row.gaps.some(gap => gap !== 8)) problems.push(`${at}: wrapped row gap ${row.gaps.join("/")} not 8`);
    } else if (row.case === "element start") {
      if (row.leading !== 16) problems.push(`${at}: start-aligned leading edge ${row.leading} not 16`);
      if (row.gaps.some(gap => gap !== 8)) problems.push(`${at}: gap between actions ${row.gaps.join("/")} not 8`);
    } else if (row.case === "element center" || row.case === "element space-between") {
      if (row.leading !== row.trailing || row.leading < 16) problems.push(`${at}: ${row.leading}/${row.trailing} not equal and at least 16`);
      if (row.case === "element center" && row.gaps.some(gap => gap !== 8)) problems.push(`${at}: centered gap ${row.gaps.join("/")} not 8`);
      if (row.case === "element space-between" && !row.gaps.every(gap => gap > 8)) problems.push(`${at}: space-between gap ${row.gaps.join("/")} not above the 8 px minimum`);
    } else {
      if (row.trailing !== 16) problems.push(`${at}: trailing edge ${row.trailing} not 16`);
      if (row.gaps.some(gap => gap !== 8)) problems.push(`${at}: gap between actions ${row.gaps.join("/")} not 8`);
    }
    check(`card actions gap ${at}`);
  }
  assert.deepEqual(problems, [], `${engine}: the element matches the factory's action gap and edges`);
  console.log(`${engine}: ${rows.length} card action readings match the factory's gap and edges`);
}
