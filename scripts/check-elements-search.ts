// <m-search> in a real browser, for scripts/check-elements.ts: the combobox
// in its shadow root, the open view in the top layer (docked over a scrim,
// full screen as a modal), the suggestion declarations updated in place, the
// value model and form association, and parity with the factory in light DOM.

import { checkSearchSuggestionLayout } from "./check-search-suggestion-layout";
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { settle } from "./browser-settle";

interface Context {
  browser: Browser;
  page: Page;
  /** The check server's origin, which serves the elements and the stylesheet. */
  origin: string;
  check: (name: string) => void;
  fresh: (page: Page, html: string) => Promise<void>;
}

type Entry = { type: string; detail: unknown };
type SearchHost = HTMLElement & {
  component: (Record<string, unknown> & {
    element: HTMLElement;
    isExpanded: () => boolean;
    setSuggestions: (suggestions: unknown[]) => void;
  }) | null;
  value: string;
  show: () => unknown;
  close: () => unknown;
  focus: () => void;
};
type LogWin = Window & { __log: Entry[] };

const ICON = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 4h16v16H4z"/></svg>';
const COVER = `<div id="cover" style="position: relative; z-index: 9999; height: 300px; background: rgb(255, 0, 0)"></div>
  <button id="out" type="button">Outside</button>`;

export const checkSearch = async ({ browser, page, origin, check, fresh }: Context): Promise<void> => {
  const wait = (ms: number): Promise<unknown> => page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), ms);
  const listen = (id: string): Promise<void> =>
    page.evaluate((id) => {
      const w = window as unknown as LogWin;
      w.__log = [];
      const el = document.getElementById(id) as HTMLElement;
      for (const type of ["input", "change", "select", "open", "close", "action"]) {
        el.addEventListener(type, (e) => w.__log.push({ type, detail: e instanceof CustomEvent ? e.detail : "native" }));
      }
    }, id);
  const log = (): Promise<Entry[]> => page.evaluate(() => (window as unknown as LogWin).__log.splice(0));
  /** The deepest focused element: the combobox, or its id or label. */
  const focused = (): Promise<string | null> =>
    page.evaluate(() => {
      let active = document.activeElement;
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      if (active?.getAttribute("role") === "combobox") return "combobox";
      return active ? active.id || active.getAttribute("aria-label") : null;
    });
  /** The search's state, as the page and the form see it. */
  const state = (id: string): Promise<Record<string, unknown>> =>
    page.evaluate((id) => {
      const el = document.getElementById(id) as SearchHost;
      const input = el.shadowRoot?.querySelector("input") as HTMLInputElement;
      const form = el.closest("form");
      return {
        value: el.value,
        text: input.value,
        form: form ? new FormData(form).get(el.getAttribute("name") ?? "") : undefined,
        open: el.component?.isExpanded() ?? null,
        attribute: el.hasAttribute("open"),
      };
    }, id);
  /** The open surface: where it is, how it looks, what it sits over. */
  const surface = (id: string): Promise<Record<string, unknown>> =>
    page.evaluate((id) => {
      const el = document.getElementById(id) as HTMLElement;
      const root = el.shadowRoot as ShadowRoot;
      const view = root.querySelector('[class*="search__surface"]') as HTMLElement;
      const r = view.getBoundingClientRect();
      const bar = (root.firstElementChild as HTMLElement).getBoundingClientRect();
      // The surface is only a box: the results and the scrim carry the look.
      // Docked search paints its scrim on [data-search-scrim]::backdrop while
      // silencing the surface's own ::backdrop; modal search keeps its own.
      const results = getComputedStyle(root.querySelector('[class*="search__content"]') as HTMLElement).backgroundColor;
      const modal = view.matches(":modal");
      const viewBackdrop = getComputedStyle(view, "::backdrop");
      const scrimEl = root.querySelector("[data-search-scrim]") as HTMLElement | null;
      const scrimBackdrop = scrimEl ? getComputedStyle(scrimEl, "::backdrop") : null;
      const hasScrim = modal
        ? viewBackdrop.backgroundColor !== "rgba(0, 0, 0, 0)"
        : !!scrimEl
          && scrimEl.matches(":popover-open")
          && !!scrimBackdrop
          && scrimBackdrop.backgroundColor !== "rgba(0, 0, 0, 0)"
          && Number.parseFloat(scrimBackdrop.opacity) === 1
          && (Number.parseFloat(viewBackdrop.opacity) === 0 || viewBackdrop.backgroundColor === "rgba(0, 0, 0, 0)");
      const list = root.querySelector('[role="listbox"]') as HTMLElement;
      const l = list.getBoundingClientRect();
      const cover = (document.getElementById("cover") as HTMLElement).getBoundingClientRect();
      // Over the suggestions, where the cover is under the view.
      const hit = root.elementFromPoint(l.left + l.width / 2, l.top + Math.min(20, l.height / 2));
      return {
        inRoot: view.getRootNode() === root,
        popoverOpen: view.matches(":popover-open"),
        modal,
        styled: !["rgba(0, 0, 0, 0)", "rgb(255, 0, 0)"].includes(results) && hasScrim,
        overCover: l.bottom > cover.top && l.top < cover.bottom,
        above: !!hit && view.contains(hit),
        onBar: Math.abs(r.top - bar.top) < 1 && Math.abs(r.left - bar.left) < 1 && Math.abs(r.width - bar.width) < 1,
      };
    }, id);
  const DOCKED = { inRoot: true, popoverOpen: true, modal: false, styled: true, overCover: true, above: true, onBar: true };
  /** The option aria-activedescendant points at, by its value. */
  const active = (id: string): Promise<string | null> =>
    page.evaluate((id) => {
      const root = (document.getElementById(id) as HTMLElement).shadowRoot as ShadowRoot;
      const ref = root.querySelector("input")?.getAttribute("aria-activedescendant");
      return ref ? (root.getElementById(ref)?.getAttribute("data-value") ?? null) : null;
    }, id);
  /** The rendered suggestions' texts. */
  const options = (id: string): Promise<string[]> =>
    page.evaluate((id) => {
      const root = (document.getElementById(id) as HTMLElement).shadowRoot as ShadowRoot;
      return Array.from(root.querySelectorAll('[role="option"]')).map((o) => (o.textContent ?? "").trim());
    }, id);

  const announcements = [];
  for (const [viewMode, emptyText] of [["docked", null], ["fullscreen", "Aucune suggestion"]] as const) {
    await fresh(page, `<m-search id="filter" view-mode="${viewMode}" aria-label="Filter fruit"
      ${emptyText === null ? "" : `no-suggestions-text="${emptyText}"`}>
      <m-search-suggestion>Apple</m-search-suggestion>
      <m-search-suggestion>Apricot</m-search-suggestion>
    </m-search>`);
    const field = page.getByRole("combobox", { name: "Filter fruit" });
    await field.click();
    await settle(page);
    await page.evaluate(() => {
      const host = document.getElementById("filter") as SearchHost;
      const status = host.shadowRoot!.querySelector('[role="status"]')!;
      const writes: string[] = [];
      const observer = new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.addedNodes) if (node.textContent) writes.push(node.textContent);
        }
      });
      observer.observe(status, { childList: true });
      Object.assign(window, { searchStatusWrites: writes });
      host.addEventListener("input", () => {
        const query = host.value.toLowerCase();
        host.component!.setSuggestions(query ? ["Apple", "Apricot"].filter(value => value.toLowerCase().startsWith(query)) : []);
      });
    });
    const read = () => page.evaluate(async () => {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const host = document.getElementById("filter") as SearchHost;
      const writes = (window as Window & { searchStatusWrites?: string[] }).searchStatusWrites!;
      return { text: host.shadowRoot!.querySelector('[role="status"]')!.textContent, writes: writes.splice(0) };
    });
    await field.pressSequentially("z");
    const noMatches = await read();
    await field.pressSequentially("x");
    const stillNoMatches = await read();
    await field.fill("ap");
    const matches = await read();
    await field.fill("");
    const emptyQuery = await read();
    await field.pressSequentially("z");
    await read();
    await page.evaluate(() => void (document.getElementById("filter") as SearchHost).close());
    const collapsed = await read();
    announcements.push({ viewMode, noMatches, stillNoMatches, matches, emptyQuery, collapsed });
  }
  assert.deepEqual(announcements, [
    ["docked", "No suggestions"], ["fullscreen", "Aucune suggestion"],
  ].map(([viewMode, emptyText]) => ({
    viewMode,
    noMatches: { text: emptyText, writes: [emptyText] },
    stillNoMatches: { text: emptyText, writes: [] },
    matches: { text: "2 suggestions", writes: ["2 suggestions"] },
    emptyQuery: { text: "", writes: [] },
    collapsed: { text: "", writes: [] },
  })), "search announces each changed status once after filtering, with configurable empty results text");
  check("search: filtered zero results announce once, with configurable text and silence on empty input or collapse");

  // ------------------------------------------------------------ docked
  await fresh(
    page,
    `<form id="qf"><fieldset id="qfs" style="border: 0; margin: 0; padding: 0"><label for="q" id="ql">Find</label>
       <div style="width: 480px"><m-search id="q" name="q" placeholder="Search fruit" aria-label="Find fruit" value="kiwi"
         trailing-icon='${ICON}' trailing-label="Voice">
         <m-search-suggestion value="apple" icon='${ICON}'>Apple</m-search-suggestion>
         <m-search-suggestion value="apricot">Apricot</m-search-suggestion>
         <m-search-suggestion value="banana" label="Banana"></m-search-suggestion>
       </m-search></div></fieldset></form>
     ${COVER}
     <div id="qfactory" style="width: 480px"></div>`
  );
  await listen("q");

  const semantics = await page.evaluate(() => {
    const el = document.getElementById("q") as SearchHost;
    const root = el.shadowRoot as ShadowRoot;
    const input = root.querySelector("input") as HTMLInputElement;
    const listbox = root.getElementById(input.getAttribute("aria-controls") ?? "");
    el.setAttribute("placeholder", "Fruit");
    const label = input.getAttribute("aria-label");
    return {
      role: input.getAttribute("role"),
      expanded: input.getAttribute("aria-expanded"),
      autocomplete: input.getAttribute("aria-autocomplete"),
      listbox: listbox?.getAttribute("role"),
      label,
      placeholder: input.placeholder,
    };
  });
  assert.deepEqual(semantics, {
    role: "combobox", expanded: "false", autocomplete: "list", listbox: "listbox", label: "Find fruit", placeholder: "Fruit",
  });
  assert.equal(await page.getByRole("combobox", { name: "Find fruit", exact: true }).count(), 1);
  check("search: a combobox named by aria-label, controlling its listbox in the shadow root; a new placeholder keeps the name");

  assert.deepEqual(await state("q"), { value: "kiwi", text: "kiwi", form: "kiwi", open: false, attribute: false });
  await page.evaluate(() => (document.getElementById("q") as HTMLElement).setAttribute("value", "fig"));
  const moved = await state("q");
  await page.evaluate(() => {
    (document.getElementById("q") as SearchHost).value = "";
    (document.getElementById("q") as HTMLElement).setAttribute("value", "plum");
  });
  assert.deepEqual({ moved: moved.value, dirty: (await state("q")).value, events: await log() }, { moved: "fig", dirty: "", events: [] });
  check("search: the value attribute is the default and the form value; set by script, the value stays; neither dispatches");

  const combobox = page.getByRole("combobox", { name: "Find fruit", exact: true });
  await combobox.click();
  await settle(page);
  assert.deepEqual(await surface("q"), DOCKED, "the docked view");
  assert.deepEqual(await log(), [{ type: "open", detail: null }]);
  assert.deepEqual(await state("q"), { value: "", text: "", form: "", open: true, attribute: true });
  check("search: the docked view opens in the top layer on the bar, :popover-open, styled, above z-index 9999; open once, reflected");

  await page.keyboard.type("ap");
  assert.deepEqual(await log(), [
    { type: "input", detail: { value: "a" } },
    { type: "input", detail: { value: "ap" } },
  ]);
  assert.equal((await state("q")).form, "ap");
  check("search: typing dispatches input per key, with the value, and the form value follows");

  await page.keyboard.press("ArrowDown");
  const path = [await active("q")];
  await page.keyboard.press("ArrowDown");
  path.push(await active("q"));
  await page.keyboard.press("ArrowDown");
  path.push(await active("q"));
  await page.keyboard.press("ArrowUp");
  path.push(await active("q"));
  assert.deepEqual(path, ["apple", "apricot", "banana", "apricot"]);
  await page.keyboard.press("Enter");
  await settle(page);
  // Enter on a highlighted suggestion is its selection, not a submit of "ap"
  assert.deepEqual(await log(), [{ type: "select", detail: { value: "apricot" } }, { type: "close", detail: null }]);
  assert.deepEqual(await state("q"), { value: "apricot", text: "apricot", form: "apricot", open: false, attribute: false });
  assert.equal(await focused(), "combobox", "focus stays on the combobox");
  check("search: arrows move aria-activedescendant through the suggestions; Enter selects one (select once, close once, no change); focus stays");

  await page.keyboard.press("Enter");
  assert.deepEqual(await log(), [{ type: "change", detail: { value: "apricot" } }]);
  check("search: Enter commits the query as change");

  await page.evaluate(() => void (document.getElementById("q") as SearchHost).show());
  await settle(page);
  await page.keyboard.press("Escape");
  await settle(page);
  const cleared = { events: await log(), state: await state("q") };
  await page.keyboard.press("Escape");
  await settle(page);
  assert.deepEqual(cleared, {
    events: [{ type: "open", detail: null }, { type: "input", detail: { value: "" } }],
    state: { value: "", text: "", form: "", open: true, attribute: true },
  });
  assert.deepEqual(await log(), [{ type: "close", detail: null }]);
  assert.equal(await focused(), "combobox", "focus stays on the combobox");
  check("search: show() opens it; Escape clears the query (input), then closes it once; focus stays on the combobox");

  await page.evaluate(() => void (document.getElementById("q") as SearchHost).show());
  await settle(page);
  await page.getByRole("button", { name: "Outside", exact: true }).click();
  await settle(page);
  assert.deepEqual(await log(), [{ type: "open", detail: null }, { type: "close", detail: null }]);
  assert.equal((await state("q")).attribute, false);
  check("search: a press outside closes the docked view once");

  // Declarations change under the open view: redrawn in place, once per batch
  await page.evaluate(() => void (document.getElementById("q") as SearchHost).show());
  await settle(page);
  await log();
  const before = await options("q");
  const edits = await page.evaluate(async () => {
    const el = document.getElementById("q") as SearchHost;
    const root = el.shadowRoot as ShadowRoot;
    const list = root.querySelector('[role="listbox"]') as HTMLElement;
    const component = el.component;
    const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => r(null)));
    const texts = (): string[] => Array.from(list.querySelectorAll('[role="option"]')).map((o) => (o.textContent ?? "").trim());
    let redraws = 0;
    new MutationObserver((records) => void (redraws += records.some((r) => r.removedNodes.length) ? 1 : 0))
      .observe(list, { childList: true });
    const suggestion = (value: string, text: string): HTMLElement => {
      const s = document.createElement("m-search-suggestion");
      s.setAttribute("value", value);
      s.textContent = text;
      return s;
    };
    el.append(suggestion("cherry", "Cherry"));
    await frame();
    const added = texts();
    // As an app filtering on each keystroke does: all replaced at once
    el.querySelectorAll("m-search-suggestion").forEach((s) => s.remove());
    el.append(suggestion("date", "Date"), suggestion("damson", "Damson"));
    await frame();
    const replaced = texts();
    const nodes = Array.from(list.children);
    // The same suggestions again: nothing to redraw
    el.querySelectorAll("m-search-suggestion").forEach((s) => s.remove());
    el.append(suggestion("date", "Date"), suggestion("damson", "Damson"));
    await frame();
    const kept = Array.from(list.children).every((node, i) => node === nodes[i]);
    el.querySelector('[value="date"]')?.remove();
    await frame();
    return {
      same: el.component === component,
      open: el.component?.isExpanded(),
      listbox: root.querySelector('[role="listbox"]') === list,
      added, replaced, kept, removed: texts(), redraws,
      status: root.querySelector('[role="status"]')?.textContent,
    };
  });
  assert.deepEqual(before, ["Apple", "Apricot", "Banana"]);
  assert.deepEqual(edits, {
    same: true, open: true, listbox: true,
    added: ["Apple", "Apricot", "Banana", "Cherry"],
    replaced: ["Date", "Damson"],
    kept: true,
    removed: ["Damson"],
    redraws: 3,
    status: "1 suggestion",
  });
  assert.deepEqual(await log(), [], "declarations changing dispatch nothing");
  check("search: suggestions added, replaced and removed while open update in place, one redraw per change, none when unchanged");

  const zero = await page.evaluate(async () => {
    const el = document.getElementById("q") as SearchHost;
    el.value = "z";
    const root = el.shadowRoot as ShadowRoot;
    const status = root.querySelector('[role="status"]') as HTMLElement;
    const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => r(null)));
    let writes = 0;
    new MutationObserver(() => void (writes += 1))
      .observe(status, { childList: true, characterData: true, subtree: true });
    el.querySelectorAll("m-search-suggestion").forEach((s) => s.remove());
    await frame();
    const announced = status.textContent;
    const afterClear = writes;
    el.component!.setSuggestions([]);
    await frame();
    const stayed = writes === afterClear;
    const suggestion = document.createElement("m-search-suggestion");
    suggestion.setAttribute("value", "elderberry");
    suggestion.textContent = "Elderberry";
    el.append(suggestion);
    await frame();
    return { announced, stayed, restored: status.textContent };
  });
  assert.deepEqual(zero, { announced: "No suggestions", stayed: true, restored: "1 suggestion" });
  check("search: an empty list announces No suggestions once, then the count when results return");

  await page.evaluate(() => void (document.getElementById("q") as SearchHost).close());
  await settle(page);
  await log();
  const model = await page.evaluate(() => {
    const el = document.getElementById("q") as SearchHost;
    const form = document.getElementById("qf") as HTMLFormElement;
    el.value = "melon";
    const set = new FormData(form).get("q");
    form.reset();
    const reset = el.value;
    el.setAttribute("value", "pear");
    return { set, reset, clean: el.value, form: new FormData(form).get("q") };
  });
  assert.deepEqual(model, { set: "melon", reset: "plum", clean: "pear", form: "pear" });
  assert.deepEqual(await log(), [], "a reset dispatches nothing");
  check("search: a reset returns to the value attribute, which moves the value again");

  await page.click("#ql");
  assert.equal(await focused(), "combobox", "a <label for> focuses the combobox");
  await settle(page);
  await page.evaluate(() => void (document.getElementById("q") as SearchHost).close());
  await settle(page);
  await page.focus("#out");
  await page.evaluate(() => (document.getElementById("q") as SearchHost).focus());
  assert.equal(await focused(), "combobox", "focus() focuses the combobox, not the leading button");
  await settle(page);
  await page.evaluate(() => void (document.getElementById("q") as SearchHost).close());
  await settle(page);
  const opens = (await log()).map((e) => e.type);
  assert.deepEqual(opens, ["open", "close", "open", "close"], "both open the view, as a click does");
  check("search: <label for> and focus() focus the combobox, which opens the view");

  const disabled = await page.evaluate(async () => {
    const el = document.getElementById("q") as SearchHost;
    const form = document.getElementById("qf") as HTMLFormElement;
    const input = el.shadowRoot?.querySelector("input") as HTMLInputElement;
    el.setAttribute("disabled", "");
    el.show();
    const own = { input: input.disabled, open: el.component?.isExpanded() };
    el.removeAttribute("disabled");
    (document.getElementById("qfs") as HTMLFieldSetElement).disabled = true;
    const fieldset = { input: input.disabled, form: new FormData(form).has("q"), matches: el.matches(":disabled") };
    (document.getElementById("qfs") as HTMLFieldSetElement).disabled = false;
    return { own, fieldset, after: input.disabled };
  });
  assert.deepEqual(disabled, {
    own: { input: true, open: false },
    fieldset: { input: true, form: false, matches: true },
    after: false,
  });
  check("search: disabled, by its attribute or a disabled fieldset, disables the input and does not open");

  const variant = await page.evaluate(() => {
    const el = document.getElementById("q") as SearchHost;
    const component = el.component;
    const root = component?.element as HTMLElement;
    el.setAttribute("variant", "divided");
    const divided = [root.className.includes("search--divided"), root.className.includes("search--contained")];
    el.setAttribute("full-width", "");
    const full = root.className.includes("search--full-width");
    el.removeAttribute("full-width");
    el.removeAttribute("variant");
    return { same: el.component === component, divided, full, contained: root.className.includes("search--contained") };
  });
  assert.deepEqual(variant, { same: true, divided: [true, false], full: true, contained: true });
  check("search: variant and full-width switch in place");

  const opened = await page.evaluate(() => {
    const el = document.getElementById("q") as HTMLElement;
    el.setAttribute("open", "");
    return (el as SearchHost).component?.isExpanded();
  });
  await settle(page);
  const byAttribute = await surface("q");
  await page.evaluate(() => (document.getElementById("q") as HTMLElement).removeAttribute("open"));
  await settle(page);
  assert.deepEqual({ opened, byAttribute, closed: (await state("q")).open }, { opened: true, byAttribute: DOCKED, closed: false });
  assert.deepEqual(await log(), [], "the attribute opening and closing it dispatches nothing");
  check("search: the open attribute opens and closes the view, silently");

  await page.getByRole("button", { name: "Voice", exact: true }).click();
  assert.deepEqual(await log(), [{ type: "action", detail: { value: "trailing-icon" } }]);
  check("search: a click on the trailing icon dispatches action");

  // The bar and the open view against the factory's, in light DOM
  const read = (id: string | null): Promise<Record<string, unknown>> =>
    page.evaluate((id) => {
      const w = window as unknown as { mtrl: { createSearch: (c: object) => Record<string, unknown> & { element: HTMLElement } }; __searchFactory?: { element: HTMLElement } };
      if (!id && !w.__searchFactory) {
        w.__searchFactory = w.mtrl.createSearch({
          placeholder: "Fruit", value: "pear",
          trailingItems: [{ id: "trailing-icon", type: "icon", content: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 4h16v16H4z"/></svg>', ariaLabel: "Voice" }],
          suggestions: [{ text: "Damson", value: "damson" }],
        });
        (document.getElementById("qfactory") as HTMLElement).append(w.__searchFactory.element);
      }
      const root = id ? ((document.getElementById(id) as HTMLElement).shadowRoot?.firstElementChild as HTMLElement) : (w.__searchFactory as { element: HTMLElement }).element;
      const box = (selector: string): Record<string, unknown> => {
        const node = root.querySelector(selector) as HTMLElement;
        const r = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          width: Math.round(r.width), height: Math.round(r.height), background: style.backgroundColor,
          radius: style.borderRadius, font: style.font, color: style.color,
        };
      };
      return {
        surface: box('[class*="search__surface"]'),
        container: box('[class*="search__container"]'),
        input: box("input"),
        // Not its font: the global base gives buttons the page's, the shadow
        // root keeps the browser's, and the button holds only an icon.
        icon: { ...box('[class*="search__trailing-icon"]'), font: null },
        option: root.querySelector('[role="option"]') ? box('[role="option"]') : null,
      };
    }, id);
  await page.mouse.move(890, 690); // no hover state layer on either
  await settle(page);
  await read(null); // creates the factory, which draws its suggestions on a timer
  await wait(50);
  const barParity = { element: await read("q"), factory: await read(null) };
  assert.deepEqual(barParity.element, barParity.factory, "the bar");
  await page.evaluate(() => void (document.getElementById("q") as SearchHost).show());
  await settle(page);
  const elementView = await read("q");
  await page.evaluate(() => void (document.getElementById("q") as SearchHost).close());
  await settle(page);
  await page.evaluate(() => void ((window as unknown as { __searchFactory: { expand: () => unknown } }).__searchFactory.expand()));
  await settle(page);
  const factoryView = await read(null);
  await page.evaluate(() => void ((window as unknown as { __searchFactory: { collapse: () => unknown; destroy: () => void } }).__searchFactory.collapse()));
  await settle(page);
  assert.deepEqual(elementView, factoryView, "the open view");
  check("search: the bar and the open view render as the factory's in light DOM");

  // ------------------------------------------------------------ full screen
  await fresh(
    page,
    `<m-search id="qs" view-mode="fullscreen" aria-label="Search mail">
       <m-search-suggestion>Inbox</m-search-suggestion><m-search-suggestion>Drafts</m-search-suggestion>
     </m-search>
     ${COVER}`
  );
  await listen("qs");
  await page.getByRole("combobox", { name: "Search mail", exact: true }).click();
  await settle(page);
  const modal = await page.evaluate(() => {
    const root = (document.getElementById("qs") as HTMLElement).shadowRoot as ShadowRoot;
    const view = root.querySelector('[class*="search__surface"]') as HTMLElement;
    const out = document.getElementById("out") as HTMLButtonElement;
    out.focus();
    const r = view.getBoundingClientRect();
    return {
      modal: view.matches(":modal"),
      full: Math.round(r.width) === innerWidth && Math.round(r.height) === innerHeight,
      inert: document.activeElement !== out,
    };
  });
  assert.deepEqual(modal, { modal: true, full: true, inert: true });
  assert.equal(await focused(), "combobox", "the combobox keeps focus in the modal view");
  await page.keyboard.press("ArrowDown");
  assert.equal(await active("qs"), "Inbox");
  await page.keyboard.press("Escape");
  await settle(page);
  // Escape with a highlight but no query: the view closes
  assert.deepEqual(await log(), [{ type: "open", detail: null }, { type: "close", detail: null }]);
  const back = await page.evaluate(() => {
    const el = document.getElementById("qs") as SearchHost;
    const view = el.shadowRoot?.querySelector('[class*="search__surface"]') as HTMLElement;
    el.setAttribute("view-mode", "docked");
    return { modal: view.matches(":modal"), attribute: el.hasAttribute("open") };
  });
  assert.deepEqual(back, { modal: false, attribute: false });
  assert.equal(await focused(), "combobox", "focus returns to the combobox");
  await page.evaluate(() => void (document.getElementById("qs") as SearchHost).show());
  await settle(page);
  assert.deepEqual(await surface("qs"), DOCKED, "switched to docked in place");
  await page.evaluate(() => void (document.getElementById("qs") as SearchHost).close());
  await settle(page);
  check("search: full screen opens :modal over an inert page; Escape closes it once, focus back on the combobox; view-mode switches in place");

  // A modal dialog ignores and inerts the polite status when it sits outside.
  // Chromium marks that node ignored; Firefox and WebKit make it inert.
  const statusExposure = async (selector: string): Promise<{ inside: boolean; inert: boolean; ignored: boolean | null; text: string }> => {
    const dom = await page.evaluate((selector) => {
      const host = document.querySelector(selector) as HTMLElement;
      const scope = host.shadowRoot ?? host;
      const status = scope.querySelector('[role="status"]') as HTMLElement;
      const surface = scope.querySelector("dialog") as HTMLElement;
      return { inside: surface.contains(status), inert: status.inert, text: status.textContent ?? "" };
    }, selector);
    if (browser.browserType().name() !== "chromium") return { ...dom, ignored: null };
    const client = await page.context().newCDPSession(page);
    try {
      const expression = `(() => { const host = document.querySelector(${JSON.stringify(selector)}); const scope = host.shadowRoot ?? host; return scope.querySelector('[role="status"]'); })()`;
      const evaluated = await client.send("Runtime.evaluate", { expression }) as { result: { objectId?: string } };
      if (!evaluated.result.objectId) return { ...dom, ignored: true };
      const tree = await client.send("Accessibility.getPartialAXTree", { objectId: evaluated.result.objectId, fetchRelatives: false }) as {
        nodes: Array<{ ignored?: boolean }>;
      };
      await client.send("Runtime.releaseObject", { objectId: evaluated.result.objectId });
      return { ...dom, ignored: tree.nodes[0]?.ignored ?? true };
    } finally {
      await client.detach();
    }
  };
  await fresh(
    page,
    `<div id="factory"></div>
     <m-search id="fs" view-mode="fullscreen" aria-label="Find">
       <m-search-suggestion>Inbox</m-search-suggestion><m-search-suggestion>Drafts</m-search-suggestion>
     </m-search>`
  );
  await page.getByRole("combobox", { name: "Find", exact: true }).click();
  await settle(page);
  const elementStatus = await statusExposure("#fs");
  await page.evaluate(() => void (document.getElementById("fs") as SearchHost).close());
  await settle(page);
  await page.evaluate(() => {
    const w = window as unknown as {
      mtrl: { createSearch: (config: object) => { element: HTMLElement; expand: () => void; collapse: () => void; setViewMode: (mode: string) => void } };
      __fsFactory?: { element: HTMLElement; expand: () => void; collapse: () => void; setViewMode: (mode: string) => void };
    };
    const search = w.mtrl.createSearch({ viewMode: "fullscreen", ariaLabel: "Find files", suggestions: ["Inbox", "Drafts"] });
    search.element.id = "factory-search";
    document.getElementById("factory")!.append(search.element);
    w.__fsFactory = search;
    search.expand();
  });
  await settle(page);
  const factoryStatus = await statusExposure("#factory-search");
  const exposed = { inside: true, inert: false, ignored: browser.browserType().name() === "chromium" ? false : null, text: "2 suggestions" };
  assert.deepEqual(elementStatus, exposed, "the element's full-screen status");
  assert.deepEqual(factoryStatus, exposed, "the factory's full-screen status");
  const docked = await page.evaluate(() => {
    const w = window as unknown as { __fsFactory: { collapse: () => void; setViewMode: (mode: string) => void; expand: () => void } };
    w.__fsFactory.collapse();
    w.__fsFactory.setViewMode("docked");
    w.__fsFactory.expand();
    const host = document.getElementById("factory-search") as HTMLElement;
    const status = host.querySelector('[role="status"]') as HTMLElement;
    const surface = host.querySelector("dialog") as HTMLElement;
    return { inside: surface.contains(status), inert: status.inert };
  });
  assert.deepEqual(docked, { inside: false, inert: false }, "a docked status stays on the root");
  check("search: a full-screen status is inside the dialog and exposed, for the element and the factory; docked stays outside");

  // An in-place docked → full-screen switch moves a region that already holds
  // text. The words have to be cleared and written again on the next frame,
  // or the new modal context announces nothing until the count next changes.
  await fresh(
    page,
    `<div id="factory"></div>
     <m-search id="sw" aria-label="Switch" value="in">
       <m-search-suggestion value="inbox">Inbox</m-search-suggestion>
       <m-search-suggestion value="drafts">Drafts</m-search-suggestion>
     </m-search>`
  );
  await page.getByRole("combobox", { name: "Switch", exact: true }).click();
  await settle(page);
  const switched = await page.evaluate(async () => {
    const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));
    const read = (host: HTMLElement): { status: HTMLElement; surface: HTMLElement } => {
      const scope = host.shadowRoot ?? host;
      return {
        status: scope.querySelector('[role="status"]') as HTMLElement,
        surface: scope.querySelector("dialog") as HTMLElement,
      };
    };
    const move = async (host: HTMLElement, act: () => void): Promise<{ text: string; inside: boolean; writes: string[] }> => {
      const { status, surface } = read(host);
      const writes: string[] = [];
      const observer = new MutationObserver(() => writes.push(status.textContent ?? ""));
      observer.observe(status, { childList: true, characterData: true, subtree: true });
      act();
      await frame();
      await frame();
      observer.disconnect();
      return { text: status.textContent ?? "", inside: surface.contains(status), writes };
    };
    type Mode = "docked" | "fullscreen";
    const rapid: Record<string, { text: string; inside: boolean }> = {};
    const reverse = async (
      host: HTMLElement,
      setMode: (mode: Mode) => void,
      setSuggestions: (suggestions: string[]) => void,
      name: string,
    ): Promise<void> => {
      for (const [finalMode, update] of [["docked", false], ["fullscreen", false], ["fullscreen", true]] as const) {
        setMode("docked");
        setSuggestions(["Inbox", "Drafts"]);
        await frame();
        const { text, inside } = await move(host, () => {
          setMode("fullscreen");
          if (update) setSuggestions(["Inbox"]);
          setMode("docked");
          if (finalMode === "fullscreen") setMode("fullscreen");
        });
        rapid[`${name} ends ${finalMode}${update ? " with a newer count" : ""}`] = { text, inside };
      }
    };
    const element = document.getElementById("sw") as SearchHost;
    const results: Array<{ name: string; text: string; inside: boolean; writes: string[] }> = [];
    const elementCase = async (name: string, prepare: () => void): Promise<void> => {
      element.setAttribute("view-mode", "docked");
      prepare();
      await frame();
      const got = await move(element, () => element.setAttribute("view-mode", "fullscreen"));
      results.push({ name, ...got });
    };
    results.push({ name: "element 2 suggestions", ...await move(element, () => element.setAttribute("view-mode", "fullscreen")) });
    await elementCase("element 1 suggestion", () => element.querySelector('[value="drafts"]')?.remove());
    await elementCase("element No suggestions", () => element.querySelectorAll("m-search-suggestion").forEach((node) => node.remove()));
    await reverse(element, mode => element.setAttribute("view-mode", mode),
      suggestions => element.component!.setSuggestions(suggestions), "element");
    element.close();
    const w = window as unknown as {
      mtrl: { createSearch: (config: object) => { element: HTMLElement; expand: () => void; collapse: () => void; destroy: () => void; setSuggestions: (suggestions: string[]) => void; setViewMode: (mode: string) => void } };
    };
    const factory = w.mtrl.createSearch({ ariaLabel: "Switch files", value: "in", suggestions: ["Inbox", "Drafts"] });
    factory.element.id = "switch-factory";
    document.getElementById("factory")!.append(factory.element);
    factory.expand();
    await frame();
    const factoryCase = async (name: string, suggestions: string[] | null): Promise<void> => {
      factory.setViewMode("docked");
      if (suggestions) factory.setSuggestions(suggestions);
      await frame();
      const got = await move(factory.element, () => factory.setViewMode("fullscreen"));
      results.push({ name, ...got });
    };
    await factoryCase("factory 2 suggestions", null);
    await factoryCase("factory 1 suggestion", ["Inbox"]);
    await factoryCase("factory No suggestions", []);
    await reverse(factory.element, mode => factory.setViewMode(mode),
      suggestions => factory.setSuggestions(suggestions), "factory");
    for (const action of ["collapse", "destroy"] as const) {
      factory.expand();
      factory.setViewMode("docked");
      factory.setSuggestions(["Inbox", "Drafts"]);
      await frame();
      const { text, inside } = await move(factory.element, () => {
        factory.setViewMode("fullscreen");
        factory[action]();
      });
      rapid[`factory ${action}`] = { text, inside };
    }
    return { results, rapid };
  });
  for (const item of switched.results) {
    const expected = item.name.endsWith("No suggestions") ? "No suggestions" : item.name.endsWith("1 suggestion") ? "1 suggestion" : "2 suggestions";
    assert.deepEqual(item, { name: item.name, text: expected, inside: true, writes: ["", expected] }, item.name);
    check(`search: switching an open docked view to full screen rewrites ${item.name}`);
  }

  assert.deepEqual(switched.rapid, {
    "element ends docked": { text: "2 suggestions", inside: false },
    "element ends fullscreen": { text: "2 suggestions", inside: true },
    "element ends fullscreen with a newer count": { text: "1 suggestion", inside: true },
    "factory ends docked": { text: "2 suggestions", inside: false },
    "factory ends fullscreen": { text: "2 suggestions", inside: true },
    "factory ends fullscreen with a newer count": { text: "1 suggestion", inside: true },
    "factory collapse": { text: "", inside: false },
    "factory destroy": { text: "", inside: false },
  }, "rapid view-mode changes keep the current status until the view closes");
  check("search: same-frame view reversals keep the latest announcement in the final view");

  // ------------------------------------------------------------ #263 attributes
  await fresh(
    page,
    `<div style="width: 900px"><m-search id="wa" min-width="200" max-width="30rem" aria-label="Widths"></m-search></div>
     <m-search id="nc" value="pear" no-clear-button aria-label="No clear"></m-search>
     <m-search id="nf" no-expand-on-focus aria-label="No expand"></m-search>
     <m-search id="nb" no-collapse-on-blur aria-label="No collapse"></m-search>
     <button id="elsewhere">Elsewhere</button>`
  );
  const inner = (id: string, selector: string) => page.evaluate(([id, selector]) => document.getElementById(id)!.shadowRoot!.querySelector<HTMLElement>(selector), [id, selector] as const);
  const barWidth = () => page.evaluate(() => Math.round(document.getElementById("wa")!.shadowRoot!.querySelector<HTMLElement>(".mtrl-search")!.getBoundingClientRect().width));
  assert.equal(await barWidth(), 480, "max-width takes a CSS length: 30rem");
  await page.evaluate(() => document.getElementById("wa")!.setAttribute("max-width", "300"));
  assert.equal(await barWidth(), 300, "a number is pixels, changed in place");
  await page.evaluate(() => document.getElementById("wa")!.removeAttribute("max-width"));
  assert.equal(await barWidth(), 720, "removed, the M3 720dp");
  check("search: min-width and max-width take pixels or a CSS length, in place");

  assert.equal(await inner("nc", ".mtrl-search__clear-button"), null, "no-clear-button: no clear button");
  await page.evaluate(() => document.getElementById("nc")!.removeAttribute("no-clear-button"));
  await settle(page);
  assert.notEqual(await inner("nc", ".mtrl-search__clear-button"), null, "removed, the clear button is back");
  check("search: no-clear-button leaves out the clear button");

  await page.getByRole("combobox", { name: "No expand", exact: true }).focus();
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById("nf")!.hasAttribute("open")), false, "no-expand-on-focus: focus does not open the view");
  check("search: no-expand-on-focus keeps the view closed on focus");

  await page.getByRole("combobox", { name: "No collapse", exact: true }).focus();
  await settle(page);
  await page.evaluate(() => document.getElementById("elsewhere")!.focus());
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById("nb")!.hasAttribute("open")), true, "no-collapse-on-blur: the view stays open when focus leaves");
  check("search: no-collapse-on-blur keeps the view open when focus leaves");

  // The avatar is a button: without avatar-label it has no name, and that is
  // said once, not papered over with an invented one.
  const warned = await page.evaluate(async () => {
    const seen: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => { seen.push(String(args[0])); };
    const avatar = '<img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
    for (const label of [null, "Account"]) {
      const host = document.createElement("m-search");
      host.setAttribute("avatar", avatar);
      if (label) host.setAttribute("avatar-label", label);
      document.body.append(host);
      await new Promise((resolve) => setTimeout(resolve, 50));
      host.remove();
    }
    console.warn = original;
    return seen.filter((text) => text.includes("avatar-label"));
  });
  assert.equal(warned.length, 1, "one warning, for the avatar without avatar-label");
  check("search: an avatar without avatar-label warns that its button has no name");

  await checkSearchSuggestionLayout(page, "element");
  check("search: highlighted suggestion headlines stay on one line above supporting text, in both directions");

  // ------------------------------------------------------------ restore
  // Going back restores the query the user typed over the value attribute
  const [js, css] = await Promise.all([
    fetch(`${origin}/elements.js`).then((r) => r.text()),
    fetch(`${origin}/styles.css`).then((r) => r.text()),
  ]);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/elements.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
      if (path === "/away") return new Response("<!doctype html><p>away</p>", { headers: { "Content-Type": "text/html" } });
      return new Response(
        `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
<body><form><m-search id="rq" name="rq" value="kiwi" aria-label="Restored"></m-search></form><a id="go" href="/away">away</a>
<script type="module" src="/elements.js"></script></body></html>`,
        { headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } }
      );
    },
  });
  try {
    const restorePage = await browser.newPage();
    await restorePage.goto(`http://127.0.0.1:${server.port}/`);
    await restorePage.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
    await restorePage.evaluate(() => {
      const input = document.getElementById("rq")?.shadowRoot?.querySelector("input") as HTMLInputElement;
      input.value = "mango";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await restorePage.click("#go");
    await restorePage.waitForURL(/\/away$/);
    await restorePage.goBack();
    await restorePage.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
    await restorePage
      .waitForFunction(() => (document.getElementById("rq") as SearchHost).value === "mango", undefined, { timeout: 5_000 })
      .catch(() => undefined);
    const restored = await restorePage.evaluate(() => (document.getElementById("rq") as SearchHost).value);
    await restorePage.close();
    assert.equal(restored, "mango", "going back restores the query over the value attribute");
    check("search: going back restores the query");
  } finally {
    server.stop(true);
  }
};
