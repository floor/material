import { expect, test } from "bun:test";
import createDrawer, { createNavigationDrawer, type DrawerSectionEvent } from "../../src/components/drawer";
import * as coreIcons from "../../src/core/icons";
import { setIcons } from "../../src/core/icons";
import { callbacksFixture } from "./callbacks.fixture";

const mount = callbacksFixture();

test("drawer links use native anchors and preserve modified activation", () => {
  const changes: string[] = [];
  const drawer = mount(createDrawer({
    onSelect: ({ value, originalEvent }) => { changes.push(value); originalEvent.preventDefault(); },
    items: [
      { id: "plain", label: "Plain", active: true },
      { id: "leaf", label: "Leaf", href: "/leaf", icon: "<svg data-normal></svg>", activeIcon: "<svg data-active></svg>" },
      { id: "blocked", label: "Blocked", href: "/blocked", disabled: true },
      { id: "url", label: "Unsupported URL", href: "invalid:destination" },
    ],
  }));
  const row = (id: string) => drawer.element.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
  expect(row("plain").localName).toBe("button");
  expect(row("leaf").localName).toBe("a");
  expect(row("leaf").getAttribute("href")).toBe("/leaf");
  expect(row("blocked").getAttribute("role")).toBe("link");
  expect(row("blocked").hasAttribute("href")).toBe(false);
  expect(row("blocked").getAttribute("aria-disabled")).toBe("true");
  expect(row("blocked").tabIndex).toBe(-1);
  expect(row("url").getAttribute("href")).toBe("about:blank");
  drawer.setActive("blocked");
  expect(drawer.getActive()).toBe("plain");

  for (const options of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, ...options });
    // Inspect the component before suppressing JSDOM's native navigation.
    let defaultPrevented: boolean | undefined;
    const preventNavigation = (click: Event) => {
      defaultPrevented = click.defaultPrevented;
      click.preventDefault();
    };
    row("leaf").addEventListener("click", preventNavigation, { once: true });
    row("leaf").dispatchEvent(event);
    expect(defaultPrevented).toBe(false);
  }
  row("blocked").click();
  expect(changes).toEqual([]);
  expect(drawer.getActive()).toBe("plain");
  row("leaf").click();
  expect(changes).toEqual(["leaf"]);
  expect(drawer.getActive()).toBe("leaf");
  expect(row("leaf").getAttribute("aria-current")).toBe("page");
  expect(row("leaf").querySelector("[data-active]")).not.toBeNull();
  drawer.setActive("plain");
  expect(row("leaf").hasAttribute("aria-current")).toBe(false);
  expect(row("leaf").querySelector("[data-normal]")).not.toBeNull();
});

test("drawer section state, focus, events, section ids and nested badges", () => {
  const changes: DrawerSectionEvent[] = [];
  const selected: string[] = [];
  const drawer = mount(createDrawer({
    open: true,
    onExpand: event => changes.push(event),
    onCollapse: event => changes.push(event),
    onSelect: event => selected.push(event.id),
    items: [
      { id: "auto", label: "Automatic", items: [{ id: "active", label: "Active", active: true }] },
      { id: "closed", label: "Explicitly closed", expanded: false, items: [{ id: "nested", href: "#nested", label: "Nested" }] },
      { id: "open", label: "Explicitly open", expanded: true, items: [{ id: "child", label: "Child" }, { type: "divider" }] },
      { type: "section", label: "Static" },
    ],
  }));
  const row = (id: string) => drawer.element.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
  const toggle = (id: string) => drawer.element.querySelector<HTMLElement>(`.mtrl-drawer__item-toggle[data-id="${id}"]`)!;
  expect(drawer.getExpandedSections()).toEqual(["auto", "open"]);
  // The header is a label (a div, no tab stop); its chevron is the control.
  expect(row("auto").localName).toBe("div");
  expect(row("auto").hasAttribute("tabindex")).toBe(false);
  expect(toggle("auto").localName).toBe("button");
  expect(toggle("auto").getAttribute("aria-label")).toBe("Automatic");
  expect(toggle("auto").getAttribute("aria-expanded")).toBe("true");
  // An explicit tab stop: WebKit's default Tab skips native buttons.
  expect(toggle("auto").getAttribute("tabindex")).toBe("0");
  expect(row("auto").classList.contains("mtrl-drawer__item--has-active")).toBe(true);
  expect(drawer.element.querySelector(".mtrl-drawer__section-label")?.textContent).toBe("Static");
  const button = toggle("closed");
  const header = row("closed");
  const panel = drawer.element.querySelector<HTMLElement>(`#${button.getAttribute("aria-controls")}`)!;
  expect(panel.getAttribute("aria-labelledby")).toBe(header.querySelector(".mtrl-drawer__item-label")!.id);
  expect(panel.getAttribute("role")).toBe("group");
  expect(panel.hasAttribute("inert")).toBe(true);

  expect(drawer.getItems()[1].expanded).toBe(false);
  drawer.setActive("nested");
  expect(drawer.getItems()[1].expanded).toBe(true);
  expect(drawer.isSectionExpanded("closed")).toBe(true);
  expect(changes).toEqual([]);
  expect(row("nested").getAttribute("aria-current")).toBe("page");
  row("nested").focus();
  expect(drawer.collapseSection("closed")).toBe(drawer);
  expect(document.activeElement).toBe(button);
  expect(panel.hasAttribute("inert")).toBe(true);
  expect(header.classList.contains("mtrl-drawer__item--has-active")).toBe(true);
  expect(drawer.getActive()).toBe("nested");
  expect(changes).toEqual([{ id: "closed", value: "closed", label: "Explicitly closed", expanded: false }]);
  drawer.collapseSection("closed").expandSection("missing");
  button.click();
  expect(drawer.getExpandedSections()).toEqual(["auto", "closed", "open"]);
  expect(changes).toHaveLength(2);
  expect(changes[1].originalEvent).toBeInstanceOf(MouseEvent);
  expect(selected).toEqual([]);
  drawer.setBadge("nested", "2").setBadge("closed", "3");
  expect(row("nested").querySelector(".mtrl-drawer__item-badge")?.textContent).toBe("2");
  expect(header.querySelector(".mtrl-drawer__item-badge")?.nextElementSibling?.className).toBe("mtrl-drawer__item-toggle");
  expect(drawer.getItems()[1].items?.[0].badge).toBe("2");
  drawer.toggleSection("closed");
  expect(drawer.getItems()[1].expanded).toBe(false);

  const other = mount(createDrawer({ items: [{ id: "closed", items: [{ id: "one", active: true }], expanded: false }] }));
  expect(other.isSectionExpanded("closed")).toBe(false);
  expect(other.element.querySelector("[aria-controls]")?.getAttribute("aria-controls")).not.toBe(panel.id);
  other.setActive("one");
  expect(other.isSectionExpanded("closed")).toBe(true);
});

test("drawer sections use the registered chevron and keep the default fallback", () => {
  const items = [{ id: "group", items: [{ id: "child" }] }];
  try {
    setIcons({ "expand-more": "<svg data-custom-chevron></svg>" });
    const custom = mount(createDrawer({ items }));
    expect(custom.element.querySelector(".mtrl-drawer__item-chevron [data-custom-chevron]")).not.toBeNull();
  } finally {
    setIcons({ "expand-more": null });
  }
  const fallback = mount(createDrawer({ items }));
  const glyph = Reflect.get(coreIcons, "EXPAND_MORE_ICON");
  expect(typeof glyph).toBe("string");
  const expected = fallback.element.ownerDocument.createElement("span");
  expected.innerHTML = glyph;
  expect(fallback.element.querySelector(".mtrl-drawer__item-chevron svg")?.outerHTML)
    .toBe(expected.firstElementChild?.outerHTML);
});

test("createNavigationDrawer and createDrawer build the same element", () => {
  const config = { items: [{ id: "home", label: "Home", icon: "<svg></svg>", active: true }], headline: "Components" };
  const navigationDrawer = createNavigationDrawer(config);
  const drawer = createDrawer(config);
  expect(navigationDrawer.element.outerHTML).toBe(drawer.element.outerHTML);
  expect(navigationDrawer.element.className).toBe(drawer.element.className);
  navigationDrawer.destroy();
  drawer.destroy();
});

test("selectable sections keep an initial selection, and a panel is named once", () => {
  const drawer = mount(createDrawer({
    open: true,
    items: [
      { type: "section", id: "perf", label: "Performance", selectable: true, active: true, items: [{ id: "genai", label: "Generative AI" }] },
      { id: "indexing", label: "Indexing", items: [{ id: "pages", label: "Pages" }] },
    ],
  }));
  const header = drawer.element.querySelector<HTMLElement>('.mtrl-drawer__item--selectable[data-id="perf"]')!;
  expect(drawer.getActive()).toBe("perf");
  expect(header.getAttribute("aria-current")).toBe("page");
  // The panel takes its name from the header's label alone: the chevron's
  // own aria-label must not repeat it ("Indexing Indexing").
  for (const id of ["perf", "indexing"]) {
    const toggle = drawer.element.querySelector<HTMLElement>(`.mtrl-drawer__item-toggle[data-id="${id}"]`)!;
    const panel = drawer.element.querySelector<HTMLElement>(`#${toggle.getAttribute("aria-controls")}`)!;
    const names = panel.getAttribute("aria-labelledby")!.split(" ").map(ref => drawer.element.querySelector(`#${ref}`)!);
    expect(names.length).toBe(1);
    expect(names[0].classList.contains("mtrl-drawer__item-label")).toBe(true);
    expect(names[0].textContent).toBe(id === "perf" ? "Performance" : "Indexing");
  }
});

test("expandOnActive expands a selectable section when it becomes active, and an item overrides it", () => {
  const events: Array<{ type: string; id: string; click: boolean }> = [];
  const drawer = mount(createDrawer({
    open: true,
    expandOnActive: true,
    onSelect: ({ originalEvent }) => originalEvent.preventDefault(),
    onExpand: event => events.push({ type: "expand", id: event.id, click: event.originalEvent instanceof MouseEvent }),
    onCollapse: event => events.push({ type: "collapse", id: event.id, click: event.originalEvent instanceof MouseEvent }),
    items: [
      { id: "inbox", label: "Inbox" },
      { id: "shape", label: "Shape", href: "#shape", items: [{ id: "pages", label: "Pages" }] },
      { id: "off", label: "No expand", selectable: true, expandOnActive: false, items: [{ id: "off-child", label: "Child" }] },
      { id: "plain", label: "Plain", items: [{ id: "plain-child", label: "Plain child" }] },
    ],
  }));
  const row = (id: string) => drawer.element.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
  const toggle = (id: string) => drawer.element.querySelector<HTMLElement>(`.mtrl-drawer__item-toggle[data-id="${id}"]`)!;

  expect(drawer.isSectionExpanded("shape")).toBe(false);
  row("shape").click();
  expect(drawer.getActive()).toBe("shape");
  expect(drawer.isSectionExpanded("shape")).toBe(true);
  expect(toggle("shape").getAttribute("aria-expanded")).toBe("true");
  expect(events).toEqual([{ type: "expand", id: "shape", click: true }]);

  toggle("shape").click();
  expect(drawer.isSectionExpanded("shape")).toBe(false);
  expect(drawer.getActive()).toBe("shape");
  expect(events.at(-1)).toEqual({ type: "collapse", id: "shape", click: true });

  drawer.setActive("inbox").setActive("shape");
  expect(drawer.isSectionExpanded("shape")).toBe(true);
  expect(events.at(-1)).toEqual({ type: "expand", id: "shape", click: false });

  row("off").click();
  drawer.setActive("off");
  expect(drawer.isSectionExpanded("off")).toBe(false);
  drawer.setActive("plain-child");
  expect(drawer.isSectionExpanded("plain")).toBe(true);
  expect(events.filter(event => event.id === "plain")).toEqual([]);
});

test("expandOnActive defaults to false and an item can opt in", () => {
  const events: string[] = [];
  const drawer = mount(createDrawer({
    open: true,
    onSelect: ({ originalEvent }) => originalEvent.preventDefault(),
    onExpand: event => events.push(event.id),
    items: [
      { id: "shape", label: "Shape", href: "#shape", items: [{ id: "pages", label: "Pages" }] },
      { id: "optin", label: "Opt in", selectable: true, expandOnActive: true, items: [{ id: "optin-child", label: "Child" }] },
    ],
  }));
  const row = (id: string) => drawer.element.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
  row("shape").click();
  expect(drawer.isSectionExpanded("shape")).toBe(false);
  drawer.setActive("shape");
  expect(drawer.isSectionExpanded("shape")).toBe(false);
  row("optin").click();
  expect(drawer.isSectionExpanded("optin")).toBe(true);
  expect(events).toEqual(["optin"]);
});

test("expandOnActive opens an initially active selectable section unless expanded says otherwise", () => {
  const open = mount(createDrawer({
    expandOnActive: true,
    items: [{ id: "shape", label: "Shape", href: "#shape", active: true, items: [{ id: "pages", label: "Pages" }] }],
  }));
  expect(open.isSectionExpanded("shape")).toBe(true);
  const closed = mount(createDrawer({
    expandOnActive: true,
    items: [{ id: "shape", label: "Shape", href: "#shape", active: true, expanded: false, items: [{ id: "pages", label: "Pages" }] }],
  }));
  expect(closed.isSectionExpanded("shape")).toBe(false);
});

test("re-rendering keeps the focus on the same chevron or header", () => {
  const drawer = mount(createDrawer({
    open: true,
    items: [
      { id: "indexing", label: "Indexing", items: [{ id: "pages", label: "Pages" }] },
      { id: "perf", label: "Performance", selectable: true, items: [{ id: "genai", label: "Generative AI" }] },
    ],
  }));
  const toggle = () => drawer.element.querySelector<HTMLElement>('.mtrl-drawer__item-toggle[data-id="indexing"]')!;
  const perfToggle = () => drawer.element.querySelector<HTMLElement>('.mtrl-drawer__item-toggle[data-id="perf"]')!;
  toggle().focus();
  drawer.setItems(drawer.getItems().map(item => item.id === "indexing" ? { ...item, label: "Indexing (edited)" } : item));
  expect(document.activeElement).toBe(toggle());
  perfToggle().focus();
  drawer.setItems(drawer.getItems());
  expect(document.activeElement).toBe(perfToggle());
});
