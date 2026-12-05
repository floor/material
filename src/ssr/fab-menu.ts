// src/ssr/fab-menu.ts
import { PREFIX } from "../core/config";
import createMenu from "../components/menu";
import { FAB_MENU_LIST_GAP, FAB_MENU_MENU_GAP } from "../components/fab-menu/constants";
import { composeFabMenu } from "../components/fab-menu/fab-menu";
import type { FabMenuComponent, FabMenuConfig } from "../components/fab-menu/types";

const fabMenu = `.${PREFIX}-fab-menu`;
const menu = `.${PREFIX}-menu`;
const anchor = `--${PREFIX}-fab-menu-anchor`;
const gap = `${FAB_MENU_MENU_GAP}px`;
const listGap = `${FAB_MENU_LIST_GAP}px`;
const list = `${fabMenu}__list`;
const rendered = "data-mtrl-fab-menu-ssr";
const surface = `${menu}[${rendered}]`;

/** The browser lays out the open surface from the FAB's actual position. */
const menuPosition = `
${fabMenu} > ${menu}:not([${rendered}]) { transition: none; }
${fabMenu} > ${surface} {
  position: absolute;
  width: max-content;
  right: 0;
  bottom: calc(100% + ${gap});
}
@supports (top: anchor(top)) {
  ${fabMenu}__fab { anchor-name: ${anchor}; }
  ${fabMenu} > ${surface} {
    position: fixed;
    position-anchor: ${anchor};
    height: max-content;
    left: 16px;
    right: anchor(right);
    justify-self: right;
    top: 48px;
    bottom: calc(anchor(top) + ${gap});
    align-self: end;
    position-try-fallbacks: --fab-menu-above-left, --fab-menu-below, --fab-menu-below-left;
  }
  @position-try --fab-menu-above-left {
    right: 0;
    justify-self: left;
  }
  @position-try --fab-menu-below {
    top: calc(anchor(bottom) + ${gap});
    bottom: 48px;
    align-self: start;
  }
  @position-try --fab-menu-below-left {
    right: 0;
    justify-self: left;
    top: calc(anchor(bottom) + ${gap});
    bottom: 48px;
    align-self: start;
  }
}
`;

/** The list's finished item widths are intrinsic, including their loaded font. */
const listPosition = `
${list} { width: max-content; }
@supports (top: anchor(top)) {
  ${fabMenu} { anchor-name: ${anchor}; }
  ${list} {
    display: grid;
    position: fixed;
    position-anchor: ${anchor};
    inset-inline: 0 anchor(end);
    justify-self: end;
    top: 16px;
    bottom: calc(anchor(top) + ${listGap});
    height: max-content;
    align-self: end;
    position-try-fallbacks: flip-inline, --fab-list-below, --fab-list-below flip-inline;
  }
  ${fabMenu}--bottom-start ${list} {
    inset-inline: anchor(start) 0;
    justify-self: start;
  }
  ${list} > * { justify-self: inherit; }
  @position-try --fab-list-below {
    top: calc(anchor(bottom) + ${listGap});
    bottom: 16px;
    align-self: start;
  }
}
`;

export function renderFabMenu(host: HTMLElement, config: FabMenuConfig): FabMenuComponent {
  const component = composeFabMenu(config, { open: host.hasAttribute("open"), createMenu });
  if (!component.isOpen()) return component;
  const style = host.ownerDocument.createElement("style");
  if (component.getPresentation() === "menu") {
    style.setAttribute(rendered, "");
    component.element.querySelector(menu)?.setAttribute(rendered, "");
    style.textContent = menuPosition;
  } else {
    style.textContent = listPosition;
  }
  component.element.append(style);
  return component;
}
