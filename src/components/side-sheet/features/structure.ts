// src/components/side-sheet/features/structure.ts

import { SideSheetConfig } from "../types";
import { SIDE_SHEET_CLASSES, SIDE_SHEET_VARIANTS } from "../constants";

import { setHTML } from "../../../core/dom/html";
import { PREFIX } from "../../../core/config";
import { getIcon } from "../../../core/icons/registry";
import { getCleanup, type CleanupScope } from "../../../core/compose/cleanup";
import { composeIconButton } from "../../icon-button/compose";
/** The close affordance: an icon button that needs a name, not just a glyph */
const CLOSE_ICON = `<svg viewBox="0 -960 960 960" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z"/></svg>`;

/**
 * Builds the parts of the sheet and puts the whole thing on the page.
 *
 * As with the bottom sheet, the root element holds both the scrim and the
 * container, so neither depends on a parent that does not exist yet.
 */
export const withStructure =
  (config: SideSheetConfig) =>
  <C extends { element: HTMLElement; getClass: (n: string) => string }>(
    component: C
  ) => {
    const { element, getClass } = component;
    const isModal = config.variant === SIDE_SHEET_VARIANTS.MODAL;
    const root = getClass(SIDE_SHEET_CLASSES.ROOT);

    element.classList.add(root);
    element.classList.add(`${root}--${config.variant}`);
    element.classList.add(`${root}--${config.position}`);
    if (config.detached) element.classList.add(`${root}--detached`);

    // In the top layer the root's ::backdrop is the scrim
    let scrim: HTMLElement | null = null;
    if (isModal && config.layer !== "top") {
      scrim = document.createElement("div");
      scrim.className = getClass(SIDE_SHEET_CLASSES.SCRIM);
      element.appendChild(scrim);
    }

    const isTopDialog = element.localName === "dialog";
    const container = document.createElement("div");
    container.className = getClass(SIDE_SHEET_CLASSES.CONTAINER);
    if (!isTopDialog) {
      container.setAttribute("role", isModal ? "dialog" : "complementary");
      if (isModal) container.setAttribute("aria-modal", "true");
    }
    const surface = isTopDialog ? element : container;
    container.tabIndex = -1;
    if (config.width) {
      container.style.width = `${config.width}px`;
      const prefix = config.prefix ?? PREFIX;
      container.style.setProperty(`--${prefix}-side-sheet-width`, `${config.width}px`);
    }
    if (config.maxWidth) {
      container.style.maxWidth = config.detached
        ? `min(${config.maxWidth}px, calc(100vw - 32px))`
        : `${config.maxWidth}px`;
    }

    // The docked (standard) sheet paints its inner-edge divider as a real
    // surface so the token md.comp.sheet.side.docked.divider.color can be read
    // from it. Modal sheets keep no docked divider.
    if (!isModal) {
      const divider = document.createElement("div");
      divider.className = getClass(SIDE_SHEET_CLASSES.DIVIDER);
      divider.setAttribute("aria-hidden", "true");
      container.appendChild(divider);
    }

    let title: HTMLElement | null = null;
    let closeButton: HTMLButtonElement | null = null;

    if (config.title || config.closeButton) {
      const header = document.createElement("div");
      header.className = getClass(SIDE_SHEET_CLASSES.HEADER);

      if (config.title) {
        title = document.createElement("h2");
        title.className = getClass(SIDE_SHEET_CLASSES.TITLE);
        title.textContent = config.title;
        title.id = `${getClass(SIDE_SHEET_CLASSES.TITLE)}-${Math.random()
          .toString(36)
          .slice(2, 9)}`;
        surface.setAttribute("aria-labelledby", title.id);
        header.appendChild(title);
      }

      if (config.closeButton) {
        const iconButton = composeIconButton({
          icon: getIcon("close", CLOSE_ICON),
          variant: "standard",
          size: "s",
          ariaLabel: "Close",
          prefix: config.prefix || PREFIX,
          class: getClass(SIDE_SHEET_CLASSES.CLOSE),
        });
        closeButton = iconButton.element as HTMLButtonElement;
        getCleanup(component as { resources?: CleanupScope }).add(() => iconButton.destroy());
        header.appendChild(closeButton);
      }

      container.appendChild(header);
    }

    if (!config.title && config.ariaLabel) {
      surface.setAttribute("aria-label", config.ariaLabel);
    }

    const content = document.createElement("div");
    content.className = getClass(SIDE_SHEET_CLASSES.CONTENT);
    if (config.content instanceof HTMLElement) content.appendChild(config.content);
    else if (typeof config.content === "string") setHTML(content, config.content);
    container.appendChild(content);

    element.appendChild(container);
    (config.container || document.body).appendChild(element);

    return {
      ...component,
      structure: {
        scrim,
        container,
        title,
        closeButton,
        content,

        setContent(next: string | HTMLElement): void {
          content.replaceChildren();
          if (next instanceof HTMLElement) content.appendChild(next);
          else setHTML(content, next);
        },

        setTitle(next: string): void {
          if (title) {
            title.textContent = next;
            return;
          }
          title = document.createElement("h2");
          title.className = getClass(SIDE_SHEET_CLASSES.TITLE);
          title.textContent = next;
          title.id = `${getClass(SIDE_SHEET_CLASSES.TITLE)}-${Math.random()
            .toString(36)
            .slice(2, 9)}`;
          surface.removeAttribute("aria-label");
          surface.setAttribute("aria-labelledby", title.id);

          let header = container.querySelector(
            `.${getClass(SIDE_SHEET_CLASSES.HEADER)}`
          );
          if (!header) {
            header = document.createElement("div");
            header.className = getClass(SIDE_SHEET_CLASSES.HEADER);
            container.insertBefore(header, content);
          }
          header.insertBefore(title, header.firstChild);
        },
      },
    };
  };
