// src/ssr/fab-menu.ts
import { PREFIX } from "../core/config";
import { getComponentDefaults } from "../core/config/global";
import { MIN_VERTICAL_FIT } from "../core/dom/placement";
import createMenu from "../components/menu";
import {
  FAB_MENU_LIST_GAP, FAB_MENU_MENU_FROM, FAB_MENU_MENU_GAP, FAB_MENU_PRESENTATIONS,
} from "../components/fab-menu/constants";
import { composeFabMenu } from "../components/fab-menu/fab-menu";
import type { FabMenuComponent, FabMenuConfig } from "../components/fab-menu/types";

const rendered = "data-mtrl-fab-menu-ssr";
const gap = `${FAB_MENU_MENU_GAP}px`;
const listGap = `${FAB_MENU_LIST_GAP}px`;

const buildStyles = (prefix: string) => {
  const fabMenu = `.${prefix}-fab-menu`;
  const menu = `.${prefix}-menu`;
  const anchor = `--${prefix}-fab-menu-anchor`;
  const list = `${fabMenu}__list`;
  const surface = `${menu}[${rendered}]`;

// Try the uncapped sides first. If neither fits, half the total room
// rules out the tighter side while keeping the preferred side on a tie.
// For menus, relaxing bottom below anchor(top)+gap when above < MIN_VERTICAL_FIT
// keeps top clamped at 48px and height at 100px, matching the live menu.
const cappedMenuHeight = `bottom: min(calc(anchor(top) + ${gap}), calc(100dvh - ${48 + MIN_VERTICAL_FIT}px));
    max-height: stretch;
    min-height: max(${MIN_VERTICAL_FIT}px, calc((100dvh - anchor-size(height) - ${2 * (48 + FAB_MENU_MENU_GAP)}px) / 2));`;

const cappedListHeight = `max-height: stretch;
    min-height: max(0px, calc((100dvh - anchor-size(height) - ${2 * (16 + FAB_MENU_LIST_GAP)}px) / 2));`;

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
    position-try-fallbacks: --fab-menu-above-left, --fab-menu-below, --fab-menu-below-left,
      --fab-menu-capped, --fab-menu-left-capped, --fab-menu-capped flip-block, --fab-menu-left-capped flip-block;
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
  @position-try --fab-menu-capped {
    ${cappedMenuHeight}
  }
  @position-try --fab-menu-left-capped {
    right: 0;
    justify-self: left;
    ${cappedMenuHeight}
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
${fabMenu} > ${list} { width: max-content; }
@supports (top: anchor(top)) {
  ${fabMenu} { anchor-name: ${anchor}; }
  ${fabMenu} > ${list} {
    display: grid;
    position: fixed;
    position-anchor: ${anchor};
    inset-inline: 0 anchor(end);
    justify-self: end;
    top: 16px;
    bottom: calc(anchor(top) + ${listGap});
    height: max-content;
    align-self: end;
    position-try-fallbacks: flip-inline, --fab-list-below, --fab-list-below flip-inline,
      --fab-list-capped, --fab-list-capped flip-inline, --fab-list-capped flip-block, --fab-list-capped flip-block flip-inline;
  }
  ${fabMenu}--bottom-start > ${list} {
    inset-inline: anchor(start) 0;
    justify-self: start;
  }
  ${fabMenu} > ${list} > * { justify-self: inherit; }
  @position-try --fab-list-capped {
    ${cappedListHeight}
  }
  @position-try --fab-list-below {
    top: calc(anchor(bottom) + ${listGap});
    bottom: 16px;
    align-self: start;
  }
}
`;

/** Settled open-list preview styles for auto presentation below the breakpoint. */
const autoNarrowList = `
${fabMenu} > ${surface} { display: none; }
${fabMenu} > .${prefix}-fab${fabMenu}__fab {
  width: 56px;
  height: 56px;
  border-radius: 28px;
  background-color: var(--${prefix}-fab-menu-close);
  color: var(--${prefix}-fab-menu-on-close);
  transition: none;
}
${fabMenu} > .${prefix}-fab${fabMenu}__fab .${prefix}-fab__icon { visibility: hidden; transition: none; }
${fabMenu} > .${prefix}-fab${fabMenu}__fab ${fabMenu}__close { visibility: visible; transition: none; }
${fabMenu} > ${list} { display: flex; visibility: visible; transition: none; }
${fabMenu} > ${list} > ${fabMenu}__item { opacity: 1; width: auto; transition: none; }
${listPosition}
`;
  return { menu, menuPosition, listPosition, autoNarrowList };
};

export function renderFabMenu(host: HTMLElement, config: FabMenuConfig): FabMenuComponent {
  const component = composeFabMenu(config, { open: host.hasAttribute("open"), createMenu });
  if (!component.isOpen()) return component;
  const { menu, menuPosition, listPosition, autoNarrowList } = buildStyles(PREFIX);
  const style = host.ownerDocument.createElement("style");
  const mode = config.presentation ?? getComponentDefaults("fab-menu")?.presentation ?? FAB_MENU_PRESENTATIONS.AUTO;
  if (component.getPresentation() === "menu") {
    style.setAttribute(rendered, "");
    const preview = component.element.querySelector(menu);
    preview?.setAttribute(rendered, "");
    preview?.setAttribute("inert", "");
    style.textContent = mode === FAB_MENU_PRESENTATIONS.AUTO
      ? `@media (min-width: ${FAB_MENU_MENU_FROM}px) {\n${menuPosition}\n}\n@media (max-width: ${FAB_MENU_MENU_FROM - 0.02}px) {\n${autoNarrowList}\n}`
      : menuPosition;
  } else {
    style.textContent = listPosition;
  }
  component.element.append(style);
  return component;
}
