import { expect, test } from "bun:test";
import createDrawer, { type DrawerConfig } from "../../src/components/drawer";
import { drawerElement } from "../../src/elements/drawer";
import { callbacksFixture } from "../components/callbacks.fixture";

const mount = callbacksFixture();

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
