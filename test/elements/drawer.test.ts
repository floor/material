import { afterEach, expect, test } from "bun:test";
import { clearGlobalDefaults, getComponentDefaults, setComponentDefaults, setGlobalDefaults } from "../../src/core/config/global";
import createDrawer, { type DrawerConfig } from "../../src/components/drawer";
import { drawerElement } from "../../src/elements/drawer";
import { createElementClass } from "../../src/elements/define";
import { navigationDrawerSpec } from "../../src/elements/navigation-drawer";
import { callbacksFixture } from "../components/callbacks.fixture";

const mount = callbacksFixture();
afterEach(clearGlobalDefaults);

for (const key of ["drawer", "navigation-drawer"] as const) {
  test(`${key} and its alias share one replaceable defaults object`, () => {
    const other = key === "drawer" ? "navigation-drawer" : "drawer";
    const first = { headline: "Inbox", open: true };
    setComponentDefaults(key, first);
    expect(getComponentDefaults(other)).toBe(first);
    const second = { headline: "Mail" };
    setComponentDefaults(other, second);
    expect(getComponentDefaults(key)).toBe(second);
    expect(getComponentDefaults(other)).toBe(second);
    clearGlobalDefaults();
    expect(getComponentDefaults(key)).toEqual({});
    expect(getComponentDefaults(other)).toEqual({});
  });

  test(`${key} defaults reach the factory and both element names`, () => {
    setComponentDefaults(key, { headline: "Inbox" });
    expect(mount(createDrawer()).getHeadline()).toBe("Inbox");
    for (const spec of [navigationDrawerSpec, drawerElement.spec]) {
      const tag = `m-${spec.name}`;
      window.customElements.define(tag, createElementClass(spec));
      const host = document.createElement(tag);
      document.body.append(host);
      const drawer = host.shadowRoot!.querySelector('[role="navigation"]')!;
      expect(drawer.getAttribute("aria-label")).toBe("Inbox");
      host.setAttribute("headline", "Mail");
      host.removeAttribute("headline");
      expect(drawer.getAttribute("aria-label")).toBe("Inbox");
    }
  });
}

test("the full name wins as a whole within one batch and instance settings win over both", () => {
  const full = { headline: "Inbox" };
  const short = { headline: "Old", open: true };
  for (const batch of [{ "navigation-drawer": full, drawer: short }, { drawer: short, "navigation-drawer": full }]) {
    setGlobalDefaults(batch);
    expect(getComponentDefaults("drawer")).toBe(full);
    expect(getComponentDefaults("navigation-drawer")).toBe(full);
  }
  const drawer = mount(createDrawer());
  expect(drawer.getHeadline()).toBe("Inbox");
  expect(drawer.isOpen()).toBe(false);
  expect(mount(createDrawer({ headline: "Mail" })).getHeadline()).toBe("Mail");
  setGlobalDefaults({ drawer: short });
  expect(getComponentDefaults("navigation-drawer")).toBe(short);
});

const mountDrawer = (label?: string) => {
  window.customElements.define("m-navigation-drawer", createElementClass(navigationDrawerSpec));
  const host = document.createElement("m-navigation-drawer");
  host.setAttribute("headline", "Mail");
  if (label) host.setAttribute("aria-label", label);
  document.body.append(host);
  const drawer = host.shadowRoot!.querySelector('[role="navigation"]')!;
  return { host, drawer };
};

for (const state of ["absent", "empty"]) {
  test(`the drawer name follows the headline when aria-label becomes ${state}`, () => {
    const { host, drawer } = mountDrawer("Custom");
    expect(drawer.getAttribute("aria-label")).toBe("Custom");
    if (state === "absent") host.removeAttribute("aria-label");
    else host.setAttribute("aria-label", "");
    expect(drawer.getAttribute("aria-label")).toBe("Mail");
    host.setAttribute("headline", "Inbox");
    expect(drawer.getAttribute("aria-label")).toBe("Inbox");
    host.removeAttribute("headline");
    expect(drawer.getAttribute("aria-label")).toBe("Navigation");
  });
}

test("an aria-label added after connection takes precedence over later drawer headlines", () => {
  const { host, drawer } = mountDrawer();
  host.setAttribute("aria-label", "Custom");
  host.setAttribute("headline", "Inbox");
  expect(drawer.getAttribute("aria-label")).toBe("Custom");
});

test("the position attribute maps the bottom placement into the factory config", () => {
  expect(drawerElement.spec.attributes?.position).toMatchObject({ type: "string", config: "position" });
  const drawer = mount(createDrawer({ position: "bottom" }));
  expect(drawer.element.classList.contains("mtrl-drawer--bottom")).toBe(true);
});

test("expand-on-active maps to the drawer and item configs, with false overriding true", () => {
  expect(drawerElement.spec.attributes?.["expand-on-active"]).toMatchObject({
    type: "boolean-value", config: "expandOnActive", default: false,
  });
  const host = document.createElement("m-drawer");
  host.setAttribute("expand-on-active", "");
  host.innerHTML = `
    <m-drawer-item value="on" href="#on" expand-on-active="">On
      <m-drawer-item value="on-child">Child</m-drawer-item>
    </m-drawer-item>
    <m-drawer-item value="off" href="#off" expand-on-active="false">Off
      <m-drawer-item value="off-child">Child</m-drawer-item>
    </m-drawer-item>
    <m-drawer-item value="inherit" href="#inherit">Inherit
      <m-drawer-item value="inherit-child">Child</m-drawer-item>
    </m-drawer-item>`;
  const config = drawerElement.spec.config!(host) as DrawerConfig;
  expect(config.items?.map(item => [item.id, item.expandOnActive])).toEqual([
    ["on", true], ["off", false], ["inherit", undefined],
  ]);
});

test("drawer declarations read nested links, initial state and only the parent label", () => {
  const host = document.createElement("m-drawer");
  host.setAttribute("value", "child");
  host.innerHTML = `
    <m-drawer-item value="section" type="section">Section
      <m-drawer-item value="child" href="/child">Child</m-drawer-item>
    </m-drawer-item>
    <m-drawer-item type="section">Static heading</m-drawer-item>
    <m-drawer-item value="open" expanded label="Open">
      <m-drawer-item value="other" href="/other">Other</m-drawer-item>
    </m-drawer-item>`;
  const drawer = mount(createDrawer(drawerElement.spec.config!(host) as DrawerConfig));
  const section = host.querySelector('m-drawer-item[value="section"]')!;
  expect(drawer.getExpandedSections()).toEqual(["section", "open"]);
  expect(drawer.getItems()[0].label).toBe("Section");
  expect(drawer.getItems()[0].items?.[0]).toMatchObject({ id: "child", label: "Child", href: "/child", active: true });
  expect(drawer.getItems()[1]).toEqual({ type: "section", label: "Static heading" });
  expect(section.hasAttribute("expanded")).toBe(false);
  drawer.collapseSection("section");
  expect(drawerElement.spec.config!(host)).toMatchObject({ items: [{ id: "section", expanded: false }, {}, {}] });
  drawer.expandSection("section");
  expect(section.hasAttribute("expanded")).toBe(true);
});
