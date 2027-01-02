// src/components/dialog/features.ts (partial updated code)

import {
  DialogConfig,
  DialogButton,
  DialogButtonRecord,
  DialogComponent,
  DialogConfirmOptions,
  DialogFeatureComponent,
  DialogStructure,
  DialogStructured,
} from "./types";
import type { ApiOptions } from "./api";
import { roleForDialogSize } from "./config";
import createButton from "../button";
import createIconButton from "../icon-button";
import { PREFIX } from "../../core/config";
import { getCleanup, type CleanupScope } from "../../core/compose/cleanup";
import { addIdRef, removeIdRef } from "../../core/dom/attributes";
import { addClass, removeClass } from "../../core/dom/classes";

import { setHTML } from "../../core/dom/html";
import { getIcon } from "../../core/icons/registry";
import { activeElementOf, createFocusTrap, tabStops } from "../../core/dom/focus";
import { hideFromTopLayer, holdInert, onModalEscape, onTopLayerClose, showInTopLayer, type ModalEscape } from "../../core/dom/layer";
const DIALOG_EVENTS = {
  OPEN: "open",
  CLOSE: "close",
  BEFORE_OPEN: "beforeopen",
  BEFORE_CLOSE: "beforeclose",
  AFTER_OPEN: "afteropen",
  AFTER_CLOSE: "afterclose",
};

/** The basic dialog's hero icon wrapper; a caller node stays inside it across size changes. */
const createDialogIcon = (
  component: Pick<DialogFeatureComponent, "getClass">,
  icon: HTMLElement | string,
): HTMLElement => {
  const element = document.createElement("div");
  element.classList.add(component.getClass("dialog__icon"));
  if (typeof icon === "string") {
    setHTML(element, icon);
  } else {
    element.appendChild(icon);
  }
  return element;
};

/**
 * Creates the dialog DOM structure with proper divider handling
 * @param config Dialog configuration
 * @returns Component enhancer with DOM structure
 */
/** Ids for the elements that name and describe a dialog */
let dialogCount = 0;

export const withStructure =
  (config: DialogConfig, getComponent: () => DialogComponent, deferMount = false) =>
  <C extends DialogFeatureComponent>(
    component: C,
  ): C & { overlay: HTMLElement; structure: DialogStructure } => {
  // The headline names the dialog and the supporting text describes it, so
  // both need an id to point at (M3 dialog accessibility, "Labeling elements")
  const uid = `${component.getClass("dialog")}-${++dialogCount}`;
  const titleId = `${uid}-title`;
  const contentId = `${uid}-content`;
  const size = config.size || "medium";
  // The hero icon belongs to the basic dialog; a full-screen dialog leads
  // with its close affordance instead.
  const showIcon = Boolean(config.icon) && size !== "fullscreen";

  // Create the overlay element, the scrim behind the surface
  const overlay = document.createElement("div");
  overlay.classList.add(component.getClass("dialog__overlay"));

  // Set custom z-index if provided
  if (config.zIndex) {
    overlay.style.zIndex = String(config.zIndex);
  }

  // A basic dialog has no close affordance; a full-screen one does
  const showCloseButton =
    config.closeButton ?? config.size === "fullscreen";

  // Create internal structure
  let iconElement: HTMLElement | null = null;
  let closeButton: HTMLElement | undefined;
  const setCloseButton = (header: HTMLElement, visible: boolean): void => {
    if (!visible) {
      closeButton?.remove();
      return;
    }
    if (!closeButton) {
      const iconButton = createIconButton({
        icon: getIcon("close", `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      `),
        variant: "standard",
        size: "s",
        ariaLabel: "Close dialog",
        prefix: (config as { prefix?: string }).prefix || PREFIX,
        class: component.getClass("dialog__header-close"),
      });
      const button = iconButton.element;
      getCleanup(component as { resources?: CleanupScope }).add(() => iconButton.destroy());

      // Close button click handler with event-based communication
      button.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        // Use the dialog:close custom event which will be listened for in withVisibility
        component.emit("dialog:close", { source: "closeButton" });
      });

      closeButton = button;
    }

    if (closeButton.parentElement !== header) header.appendChild(closeButton);
  };

  const createHeader = () => {
    const header = document.createElement("div");
    header.classList.add(component.getClass("dialog__header"));

    if (showIcon) {
      iconElement = createDialogIcon(component, config.icon!);
      header.appendChild(iconElement);
    }

    const headerContent = document.createElement("div");
    headerContent.classList.add(component.getClass("dialog__header-content"));
    header.appendChild(headerContent);

    if (config.title) {
      const title = document.createElement("h2");
      title.classList.add(component.getClass("dialog__header-title"));
      title.id = titleId;
      title.textContent = config.title;
      headerContent.appendChild(title);
    }

    if (config.subtitle) {
      const subtitle = document.createElement("p");
      subtitle.classList.add(component.getClass("dialog__header-subtitle"));
      subtitle.textContent = config.subtitle;
      headerContent.appendChild(subtitle);
    }

    setCloseButton(header, showCloseButton);

    return header;
  };

  const createContent = () => {
    const content = document.createElement("div");
    content.classList.add(component.getClass("dialog__content"));
    content.id = contentId;

    if (config.content) {
      setHTML(content, config.content);
    }

    return content;
  };

  const createFooter = () => {
    const footer = document.createElement("div");
    footer.classList.add(component.getClass("dialog__footer"));

    // Apply footer alignment
    const alignment = config.footerAlignment || "right";
    if (alignment !== "right") {
      addClass(footer, `${component.getClass("dialog__footer")}--${alignment}`);
    }

    // Add buttons if provided
    if (Array.isArray(config.buttons) && config.buttons.length > 0) {
      config.buttons.forEach((buttonConfig) =>
        addButton(footer, buttonConfig, component, getComponent),
      );
    }

    return footer;
  };

  // A divider is an <hr> the dialog's own stylesheet paints: _dialog.scss set
  // its margin, border, height and colour already. Constructing a divider
  // component for it put that component's API in every dialog, dividers or not
  const createDividerElement = () => {
    const divider = document.createElement("hr");
    divider.classList.add(component.getClass("dialog__divider"));
    return divider;
  };

  // Create the dialog structure
  const header = createHeader();
  const content = createContent();
  const footer =
    Array.isArray(config.buttons) && config.buttons.length > 0
      ? createFooter()
      : null;

  // Add dialog classes to the main component element
  addClass(component.element, component.getClass("dialog"));

  // Closed, the surface is out of the accessibility tree and out of the Tab
  // order: `inert` hides it from assistive technology and the keyboard, and
  // `aria-hidden` keeps it out of a snapshot that reads the ARIA tree alone.
  // A caller that appends the public element itself mounts it outside the
  // scrim whose CSS hides it, and an opacity-0 dialog is still announced and
  // still reachable; open() and close() own this from here.
  component.element.inert = true;
  component.element.setAttribute("aria-hidden", "true");

  // Name and describe the dialog by its own content
  if (config.title) {
    component.element.setAttribute("aria-labelledby", titleId);
  } else if (config.ariaLabel) {
    component.element.setAttribute("aria-label", config.ariaLabel);
  }
  if (config.content) {
    addIdRef(component.element, "aria-describedby", contentId);
  }

  // Apply size class
  if (size !== "medium") {
    addClass(component.element, `${component.getClass("dialog")}--${size}`);
  }
  if (showIcon) {
    addClass(component.element, `${component.getClass("dialog")}--with-icon`);
  }

  // Apply explicit animation class; fullscreen dialogs keep their own bottom slide-up motion.
  const animation = config.animation;
  if (animation && size !== "fullscreen") {
    addClass(
      component.element,
      `${component.getClass("dialog")}--${animation}`,
    );
  }

  // Add header to dialog
  component.element.appendChild(header);

  // Create divider elements if configured
  let headerDivider: HTMLElement | null = null;
  let footerDivider: HTMLElement | null = null;

  if (config.divider) {
    // Add header divider (between header and content)
    headerDivider = createDividerElement();
    headerDivider.classList.add(
      component.getClass("dialog__header-divider"),
    );
    component.element.appendChild(headerDivider);

    // If footer exists, add footer divider (between content and footer)
    if (footer) {
      footerDivider = createDividerElement();
      footerDivider.classList.add(
        component.getClass("dialog__footer-divider"),
      );
    }
  }

  // Add content to dialog
  component.element.appendChild(content);

  // Add footer divider before footer if it exists
  if (footerDivider) {
    component.element.appendChild(footerDivider);
  }

  // Add footer to dialog if exists
  if (footer) {
    component.element.appendChild(footer);
  }

  // Add overlay to container or document.body. In the top layer the dialog
  // is a <dialog> of its own, with ::backdrop for a scrim, and goes there
  // without the overlay.
  const container = config.container || document.body;
  if (config.layer === "top") {
    if (!deferMount || config.open) container.appendChild(component.element);
  } else {
    overlay.appendChild(component.element);
    if (!deferMount || config.open) container.appendChild(overlay);
  }

  // Store elements in component
  return {
    ...component,
    overlay,
    structure: {
      titleId,
      header,
      content,
      footer,
      headerDivider,
      footerDivider,
      icon: iconElement,
      setCloseButton: (visible: boolean) => setCloseButton(header, visible),
      container,
    },
  };
};

/**
 * Add methods to manage dividers
 * @returns Component enhancer with divider management features
 */
export const withDivider =
  () =>
  <C extends DialogStructured>(
    component: C,
  ): C & Pick<ApiOptions, "divider"> => {
  return {
    ...component,
    divider: {
      /**
       * Shows or hides the dividers
       * @param show Whether to show the dividers
       * @returns Component instance for chaining
       */
      toggleDivider(show: boolean) {
        // Handle header divider
        if (show && !component.structure.headerDivider) {
          // Create and add header divider
          const headerDivider = document.createElement("hr");
          headerDivider.classList.add(
            component.getClass("dialog__divider"),
            component.getClass("dialog__header-divider"),
          );

          // Insert after header, before content
          component.element.insertBefore(
            headerDivider,
            component.structure.content,
          );

          component.structure.headerDivider = headerDivider;

          // If footer exists, add footer divider
          if (
            component.structure.footer &&
            !component.structure.footerDivider
          ) {
            const footerDivider = document.createElement("hr");
            footerDivider.classList.add(
              component.getClass("dialog__divider"),
              component.getClass("dialog__footer-divider"),
            );

            // Insert before footer
            component.element.insertBefore(
              footerDivider,
              component.structure.footer,
            );

            component.structure.footerDivider = footerDivider;
          }
        } else if (!show) {
          // Remove header divider if it exists
          if (component.structure.headerDivider) {
            component.structure.headerDivider.remove();
            component.structure.headerDivider = null;
          }

          // Remove footer divider if it exists
          if (component.structure.footerDivider) {
            component.structure.footerDivider.remove();
            component.structure.footerDivider = null;
          }
        }

        return component;
      },

      /**
       * Checks if the dialog has dividers
       * @returns Whether the dialog has dividers
       */
      hasDivider() {
        return component.structure.headerDivider !== null;
      },
    },
  };
};

/**
 * Adds button to dialog footer
 * @param footer Footer element
 * @param buttonConfig Button configuration
 * @param component Dialog component
 */
const addButton = (
  footer: HTMLElement,
  buttonConfig: DialogButton,
  // Not DialogComponent: this runs from withStructure, the first feature in
  // the pipe, so the dialog does not have its API yet. What it touches is emit
  // and _buttons, and saying so is what stops the next reader assuming the
  // rest is there. The callback resolves the public dialog when clicked.
  component: DialogFeatureComponent & {
    _buttons?: DialogButtonRecord[];
  },
  getComponent: () => DialogComponent,
) => {
  const {
    text,
    variant = "text", // Using string literal directly instead of BUTTON_VARIANTS.TEXT
    onClick,
    closeDialog = true,
    autofocus = false,
    attributes = {},
    size,
  } = buttonConfig;

  // size reaches the button; it was accepted and dropped
  const button = createButton({
    text,
    variant,
    ...(size ? { size } : {}),
    ...attributes,
  });

  // Button click handler with event-based communication
  // The forwarder hands a { event, element, originalEvent } payload, not the
  // DOM event itself. Destructured, so what reaches the declared contract
  // below is the event it says it takes.
  button.on("click", ({ originalEvent: event }) => {
    let shouldClose = closeDialog;

    // Call onClick handler if provided
    if (typeof onClick === "function") {
      try {
        const result = onClick(event, getComponent());
        if (result === false) {
          shouldClose = false;
        }
      } catch (err) {
        console.error("Error in onClick handler:", err);
      }
    }

    // Close dialog if needed - using event-based communication
    if (shouldClose) {
      component.emit("dialog:close", { source: "button", text });
    }
  });

  // Set autofocus if needed
  if (autofocus) {
    button.element.setAttribute("autofocus", "true");
  }

  footer.appendChild(button.element);

  // Store button instance
  if (!component._buttons) {
    component._buttons = [];
  }

  component._buttons.push({
    config: buttonConfig,
    instance: button,
  });
};

const adoptingOpenDialogs = new WeakSet<HTMLElement>();

/** Adopt the open state already painted by a declarative dialog. @internal */
export const adoptOpenDialog = (component: DialogComponent): void => {
  adoptingOpenDialogs.add(component.element);
  try {
    component.open();
  } finally {
    adoptingOpenDialogs.delete(component.element);
  }
};

/**
 * Add visibility control to dialog
 * @returns Component enhancer with visibility features
 */
export const withVisibility =
  (
    getComponent: () => DialogComponent,
    sizeFor?: (container: HTMLElement) => DialogConfig["size"],
  ) =>
  <C extends DialogStructured>(
    component: C,
  ): C & Pick<ApiOptions, "visibility" | "focus"> => {
  // Initial state
  const isOpen = component.config.open === true;

  // The state open() and close() change before they return. What
  // follows a call is on these timers: the surface made visible and focus
  // trapped, `afteropen`, and the removal with `afterclose`. A call the other
  // way, or destroy(), cancels what is still pending.
  let opened = isOpen;
  // The dialog's place among the open modals, while it is open: Escape is a
  // key press handled there, for the topmost one, and never the key press
  // that opened the dialog.
  let escape: ModalEscape | undefined;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let afterOpenTimer: ReturnType<typeof setTimeout> | undefined;
  let afterCloseTimer: ReturnType<typeof setTimeout> | undefined;
  // `afteropen` is due once the open duration has run and the initial focus
  // has landed, whichever comes second. With a short animationDuration under
  // reduced motion the surface's visibility is still transitioning when the
  // timer fires, so the event waits here for the focus that ends the wait.
  let afterOpenWaiting = false;

  // How long the events after opening and closing wait, unless configured:
  // the stylesheet grows the surface over duration-long2 and closes it over
  // duration-short3 (material-web dialog/internal/animations.ts)
  const openDuration = component.config.animationDuration ?? 500;
  const closeDuration = component.config.animationDuration ?? 150;

  // In the top layer the dialog is a <dialog> shown with showModal(): its
  // ::backdrop is the scrim, and a click on the backdrop lands on the dialog
  const top = component.config.layer === "top";
  const scrim = top ? component.element : component.overlay;

  // Helper functions to handle focus trap
  const focusTrap = createFocusTrap(component.element, {
    initialFocus: false,
    wrap: component.config.trapFocus !== false,
  });
  let mouseDownOnOverlay = false;
  /** Elements taken out of the page while the dialog is open */
  const inertReleases: (() => void)[] = [];
  /** The body's own overflow, put back when the dialog closes */
  let scrollLock: string | null = null;
  // The frame a pending initial focus waits on, and the request that asked for
  // it. A close, or a later request, cancels the wait: one opening's focus must
  // not arrive in the next one.
  let focusFrame: number | undefined;
  let focusView: Window | undefined;
  let focusRequest = 0;
  // The opening's initial focus is still waiting for its target to become
  // visible: `afteropen` waits with it
  let focusPending = false;

  const cancelFocusFrame = (): void => {
    // The count also tells a settle already running that it is no longer wanted
    focusRequest += 1;
    focusPending = false;
    if (focusFrame !== undefined) {
      focusView?.cancelAnimationFrame(focusFrame);
      focusFrame = undefined;
      focusView = undefined;
    }
  };

  const emit = (type: string): void => {
    component.emit?.(type, { dialog: getComponent() });
  };

  const ask = (type: string): boolean => {
    const e = {
      dialog: getComponent(),
      defaultPrevented: false,
      preventDefault: () => {
        e.defaultPrevented = true;
      },
    };
    component.emit?.(type, e);
    return e.defaultPrevented;
  };

  const stopOpen = (): void => {
    opened = false;
    clearTimeout(showTimer);
    clearTimeout(afterOpenTimer);
    afterOpenWaiting = false;
    cancelFocusFrame();
  };

  const emitAfterOpen = (): void => {
    afterOpenWaiting = false;
    if (opened) emit(DIALOG_EVENTS.AFTER_OPEN);
  };

  // The open duration has run: the event follows the initial focus when that
  // is still waiting for the surface, and is emitted now otherwise
  const afterOpenDue = (): void => {
    afterOpenTimer = undefined;
    if (focusPending) {
      afterOpenWaiting = true;
      return;
    }
    emitAfterOpen();
  };

  /**
   * Everything outside the dialog is taken out of the page while it is open:
   * `inert` stops the pointer and the keyboard reaching it, and screen readers
   * stay inside. Without it the Tab handler alone leaves a reader free to walk
   * out of a modal dialog, and the page scrolls behind the scrim.
   */
  const inertBackground = (): void => {
    if (component.config.modal === false) return;
    // showModal() has made the rest of the page inert already
    const parent = top ? null : component.overlay.parentElement;
    if (parent) {
      for (const sibling of parent.children) {
        if (sibling !== component.overlay) inertReleases.push(holdInert(sibling));
      }
    }
    const body = component.element.ownerDocument.body;
    if (body && scrollLock === null) {
      scrollLock = body.style.overflow;
      body.style.overflow = "hidden";
    }
  };

  const releaseBackground = (): void => {
    inertReleases.splice(0).forEach((release) => release());
    const body = component.element.ownerDocument.body;
    if (body && scrollLock !== null) {
      body.style.overflow = scrollLock;
      scrollLock = null;
    }
  };

  // A contained dialog's scrim covers the container, so the container is its
  // containing block while the overlay lives in it. It is scoped only when the
  // container holds the dialog: a collapsed, smaller or hidden one keeps the
  // page's scrim and its centring, which is what it had before. A static container is
  // made positioned for that; a positioned one is left as it is. The
  // container's own inline value (empty when it had none) goes back on close or
  // destroy.
  let containerPosition: string | null = null;

  const unscopeScrim = (): void => {
    removeClass(component.overlay, `${component.getClass("dialog__overlay")}--contained`);
    if (containerPosition === null) return;
    component.structure.container.style.position = containerPosition;
    containerPosition = null;
  };

  const scopeScrim = (): void => {
    const container = component.structure.container;
    if (top || container === document.body) return;

    // Measure the dialog as it lays out inside the container: its width and
    // height there are what the container has to hold, and a static container
    // is a containing block for the absolute overlay only once it is positioned.
    if (getComputedStyle(container).position === "static") {
      containerPosition ??= container.style.position;
      container.style.position = "relative";
    }
    addClass(component.overlay, `${component.getClass("dialog__overlay")}--contained`);

    // A box with no height centres the dialog on its edge, above the page; a
    // smaller or hidden one clips or hides it. All keep the page's scrim and
    // centring instead, and the container is left untouched.
    if (
      !container.clientHeight ||
      container.clientWidth < component.element.offsetWidth ||
      container.clientHeight < component.element.offsetHeight
    ) {
      unscopeScrim();
    }
  };

  /**
   * Focus the target once it can take the focus. Under prefers-reduced-motion
   * the shared reset rewrites `transition-property`, and the overlay's
   * visibility is left transitioning over the open duration: in the task the
   * visible class lands in, the first control still computes
   * `visibility: hidden`, so focus() on it leaves focus on the body. Under
   * normal motion it is already visible and focus is immediate; under reduced
   * motion it moves a frame after the surface is shown.
   */
  const focusWhenVisible = (target: HTMLElement): void => {
    const view = target.ownerDocument.defaultView;
    // The newest request names the target: the one still waiting stands down
    cancelFocusFrame();
    const request = focusRequest;
    const settle = (): void => {
      focusFrame = undefined;
      if (request !== focusRequest) return;
      const alive = opened && target.isConnected;
      if (
        alive &&
        typeof view?.requestAnimationFrame === "function" &&
        view.getComputedStyle(target).visibility === "hidden"
      ) {
        focusPending = true;
        focusFrame = view.requestAnimationFrame(settle);
        focusView = view;
        return;
      }
      if (alive) target.focus();
      focusPending = false;
      if (afterOpenWaiting) emitAfterOpen();
    };
    settle();
  };

  const trapFocus = () => {
    inertBackground();

    // Focus lands on the first interactive element in the dialog, or on the
    // dialog itself when it has none (M3 dialog accessibility, "Initial focus")
    if (component.config.autofocus !== false) {
      const requested = component.element.querySelector("[autofocus]") as HTMLElement | null;
      const target = requested || tabStops(component.element)[0] || component.element;
      focusWhenVisible(target);
    }

    focusTrap.activate();
  };

  const releaseFocus = () => {
    releaseBackground();
    // Focus goes back where it came from, whether or not it was trapped
    focusTrap.deactivate(true);
  };

  const setupEvents = () => {
    // Handle overlay close: require both mousedown and mouseup on overlay
    // to prevent accidental closes when dragging from dialog content to overlay
    if (component.config.closeOnOverlayClick !== false) {
      scrim.addEventListener("mousedown", handleOverlayMouseDown);
      document.addEventListener("mouseup", handleOverlayMouseUp);
    }

    // Escape, in both layers: a key press, prevented, so the browser sends a
    // top-layer dialog no `cancel` and never forces one closed. closeOnEscape:
    // false still takes the key: it is the topmost modal's.
    escape?.stop();
    escape = onModalEscape(
      component.element,
      () => {
        if (component.config.closeOnEscape !== false) visibility.close();
      },
      top && (() => component.element.dispatchEvent(new Event("cancel", { cancelable: true }))),
    );
  };

  const cleanupEvents = () => {
    scrim.removeEventListener("mousedown", handleOverlayMouseDown);
    document.removeEventListener("mouseup", handleOverlayMouseUp);
    escape?.stop();
  };

  /**
   * Whether a mouse event is on the scrim. In the top layer that is the
   * dialog outside its own box, which is where the backdrop is; the document
   * sees the event retargeted to a shadow host, so the path says where it was.
   */
  const onScrim = (e: MouseEvent): boolean => {
    if (!top) return e.target === component.overlay;
    if (e.composedPath()[0] !== scrim) return false;
    const box = scrim.getBoundingClientRect();
    return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
  };

  function handleOverlayMouseDown(e: MouseEvent) {
    // Track that mousedown started on the overlay itself
    mouseDownOnOverlay = onScrim(e);
  }

  function handleOverlayMouseUp(e: MouseEvent) {
    // Only close if both mousedown and mouseup were on the overlay
    if (mouseDownOnOverlay && onScrim(e)) {
      visibility.close();
    }
    mouseDownOnOverlay = false;
  }

  /** Shows the <dialog> modal; without a document to show it in, just open */
  const showModal = (): void => {
    if (!component.element.isConnected) {
      component.structure.container.appendChild(component.element);
    }
    if (!component.element.isConnected || !showInTopLayer(component.element, { kind: "modal" })) {
      component.element.setAttribute("open", "");
    }
  };

  const dialogVisibleClass = `${component.getClass("dialog")}--visible`;
  const overlayVisibleClass = `${component.getClass("dialog__overlay")}--visible`;

  // Setup initial state
  if (!sizeFor || isOpen) scopeScrim();
  if (isOpen) {
    // Born open: the closed state's guard comes off here too, or the surface
    // this creation shows could take no focus (open() is the other path)
    component.element.inert = false;
    component.element.removeAttribute("aria-hidden");
    if (top) showModal();
    addClass(component.overlay, overlayVisibleClass);
    addClass(component.element, dialogVisibleClass);

    // Setup focus trap and events
    trapFocus();
    setupEvents();
  }

  // Create visibility object with clean methods
  const visibility = {
    open() {
      // An open dialog stays as it is, and emits nothing
      if (opened) return;

      // Store the currently focused element
      focusTrap.capture();

      // An already painted server dialog is adopting state, not opening again.
      const adopting = top && adoptingOpenDialogs.delete(component.element);
      if (!adopting && ask(DIALOG_EVENTS.BEFORE_OPEN)) return;
      const size = sizeFor?.(component.structure.container);
      if (size) getComponent().setSize(size);

      // Open from here on. A close still on its way out is abandoned: the
      // dialog stays in the document, and that close has no `afterclose`.
      opened = true;
      component.element.inert = false;
      component.element.removeAttribute("aria-hidden");
      clearTimeout(afterCloseTimer);
      afterOpenWaiting = false;
      focusPending = false;

      if (top) {
        if (adopting) addClass(component.element, dialogVisibleClass);
        showModal();
        if (!adopting) {
          // A new opening animates from the hidden state.
          void component.element.offsetWidth;
          addClass(component.element, dialogVisibleClass);
        }
        trapFocus();
        setupEvents();
        if (adopting) return;
        emit(DIALOG_EVENTS.OPEN);
        // An `open` listener may have closed it again
        if (!opened) return;
        afterOpenTimer = setTimeout(afterOpenDue, openDuration);
        return;
      }

      // A caller may have mounted the public surface elsewhere. Put it back
      // inside the scrim before its background siblings are made inert.
      if (component.element.parentNode !== component.overlay) {
        component.overlay.appendChild(component.element);
      }

      // Add to DOM if needed
      if (component.overlay && !component.overlay.parentNode) {
        const container = component.structure.container || document.body;
        container.appendChild(component.overlay);
      }
      // A previous close put the container's position back: take it again
      scopeScrim();

      // An open dialog can be dismissed: Escape and the scrim, from now
      setupEvents();

      // The dialog is open: say so before returning. A listener runs before
      // the surface is visible and before focus is in; `afteropen` is the
      // event for those.
      emit(DIALOG_EVENTS.OPEN);
      // An `open` listener may have closed it again: nothing left to show
      if (!opened) return;

      // Show the overlay and the dialog together, in a later task: an element
      // inserted and made visible in the same task has no state to animate
      // from, so the scrim appeared at once while it faded on the way out
      showTimer = setTimeout(() => {
        addClass(component.overlay, overlayVisibleClass);
        addClass(component.element, dialogVisibleClass);

        // Focus moves in once the surface is visible
        trapFocus();

        if (typeof component.emit === "function") {
          afterOpenTimer = setTimeout(afterOpenDue, openDuration);
        }
      }, 10);
    },

    /** @param forced - The browser has closed the <dialog>: nothing can refuse */
    close(forced?: boolean) {
      // A closed dialog stays as it is, and emits nothing
      if (!opened) return;

      // Trigger before close event; if prevented, don't close
      if (!forced && ask(DIALOG_EVENTS.BEFORE_CLOSE)) return;

      // Closed from here on. An open that had not shown the surface yet never
      // does, and has no `afteropen`. A focus still waiting for its target is
      // this opening's, and it ends here.
      stopOpen();

      // Remove visible classes
      removeClass(component.element, dialogVisibleClass);
      removeClass(component.overlay, overlayVisibleClass);

      // Closed, and out of the accessibility tree and the Tab order at once:
      // the exit keeps painting, nothing is announced or reachable in it
      component.element.inert = true;
      component.element.setAttribute("aria-hidden", "true");

      // Out of the top layer first: the page is inert until then, and focus
      // could not go back to it. The stylesheet keeps it painted, in the top
      // layer, while it animates out.
      if (top) hideFromTopLayer(component.element);

      // Release focus and cleanup events
      releaseFocus();
      cleanupEvents();

      // Trigger close events
      emit(DIALOG_EVENTS.CLOSE);
      // A `close` listener may have opened it again: it stays in the document
      if (opened) return;

      // Remove from DOM after animation completes; a top-layer dialog stays
      // where it was rendered
      afterCloseTimer = setTimeout(() => {
        if (!top && component.overlay && component.overlay.parentNode) {
          component.overlay.parentNode.removeChild(component.overlay);
        }
        // The overlay no longer needs the container to be a containing block
        unscopeScrim();
        emit(DIALOG_EVENTS.AFTER_CLOSE);
      }, closeDuration);
    },

    toggle(open = !opened) {
      open ? this.open() : this.close();
    },

    isOpen() {
      return opened;
    },

    /** For destroy(): closed, with nothing left to run */
    cancel() {
      stopOpen();
      clearTimeout(afterCloseTimer);
      cleanupEvents();
      // Destroyed rather than closed: no afterclose is coming to restore it
      unscopeScrim();
    },
  };

  // Set up event listener for the dialog:close event
  component.on("dialog:close", () => {
    visibility.close();
  });

  // A close the browser made on its own (a form's dialog method, a close
  // request it would not let the dialog refuse a third time): the <dialog> is
  // closed, so the dialog's state follows, and beforeclose is not asked
  if (top) {
    onTopLayerClose(component.element, () => visibility.close(true));
  }

  return {
    ...component,
    visibility,
    // The API's destroy path releases focus through this
    focus: {
      trapFocus,
      releaseFocus,
    },
  };
};

/**
 * Adds content management features to dialog
 * @returns Component enhancer with content features
 */
export const withContent =
  () =>
  <C extends DialogStructured>(
    component: C,
  ): C & Pick<ApiOptions, "content"> => {
  const headerElement = component.structure.header;
  const { titleId } = component.structure;
  const { element } = component;
  const { ariaLabel } = component.config;
  const contentElement = component.structure.content;
  const footerElement = component.structure.footer;

  return {
    ...component,
    content: {
      /**
       * Sets dialog title
       * @param title Title text
       */
      setTitle(title: string) {
        let titleElement = headerElement.querySelector(
          `.${component.getClass("dialog__header-title")}`,
        );

        if (!titleElement && title) {
          // Create title element if it doesn't exist
          titleElement = document.createElement("h2");
          titleElement.id = titleId;
          titleElement.classList.add(component.getClass("dialog__header-title"));
          headerElement
            .querySelector(`.${component.getClass("dialog__header-content")}`)
            ?.appendChild(titleElement);
        }

        if (titleElement) {
          titleElement.textContent = title;
        }

        // The app can change either name between calls. Only clear our own reference.
        const labelledBy = element.getAttribute("aria-labelledby");
        const label = element.getAttribute("aria-label");
        if (title) {
          if (!labelledBy && (!label?.trim() || label === ariaLabel)) {
            element.setAttribute("aria-labelledby", titleId);
          }
        } else if (labelledBy === titleId) {
          element.removeAttribute("aria-labelledby");
          if (!label?.trim() && ariaLabel) element.setAttribute("aria-label", ariaLabel);
        }
      },

      /**
       * Gets dialog title
       * @returns Title text
       */
      getTitle() {
        const titleElement = headerElement.querySelector(
          `.${component.getClass("dialog__header-title")}`,
        );
        return titleElement?.textContent || "";
      },

      /**
       * Sets dialog subtitle
       * @param subtitle Subtitle text
       */
      setSubtitle(subtitle: string) {
        let subtitleElement = headerElement.querySelector(
          `.${component.getClass("dialog__header-subtitle")}`,
        );

        if (!subtitleElement && subtitle) {
          // Create subtitle element if it doesn't exist
          subtitleElement = document.createElement("p");
          subtitleElement.classList.add(
            component.getClass("dialog__header-subtitle"),
          );
          headerElement
            .querySelector(`.${component.getClass("dialog__header-content")}`)
            ?.appendChild(subtitleElement);
        }

        if (subtitleElement) {
          subtitleElement.textContent = subtitle;
        }
      },

      /**
       * Gets dialog subtitle
       * @returns Subtitle text
       */
      getSubtitle() {
        const subtitleElement = headerElement.querySelector(
          `.${component.getClass("dialog__header-subtitle")}`,
        );
        return subtitleElement?.textContent || "";
      },

      /**
       * Sets dialog content
       * @param content Content HTML
       */
      setContent(content: string) {
        setHTML(contentElement, content);
        if (contentElement.id) {
          if (content) addIdRef(component.element, "aria-describedby", contentElement.id);
          else removeIdRef(component.element, "aria-describedby", contentElement.id);
        }
      },

      /**
       * Gets dialog content
       * @returns Content HTML
       */
      getContent() {
        return contentElement.innerHTML;
      },

      /**
       * Gets dialog header element
       * @returns Header element
       */
      getHeaderElement() {
        return headerElement;
      },

      /**
       * Gets dialog content element
       * @returns Content element
       */
      getContentElement() {
        return contentElement;
      },

      /**
       * Gets dialog footer element
       * @returns Footer element
       */
      getFooterElement() {
        return footerElement;
      },
    },
  };
};

/**
 * Adds button management features to dialog
 * @returns Component enhancer with button features
 */
export const withButtons =
  (getComponent: () => DialogComponent) =>
  <C extends DialogStructured>(
    component: C,
  ): C & Pick<ApiOptions, "buttons"> & { _buttons: DialogButtonRecord[] } => {
  // Initialize buttons array if not already done
  if (!component._buttons) {
    component._buttons = [];
  }
  // Named in the returned object as well as mutated above, so the type says
  // what the code guarantees rather than leaving it optional downstream.
  const buttonRecords = component._buttons;

  return {
    ...component,
    _buttons: buttonRecords,
    buttons: {
      /**
       * Adds a button to the dialog footer
       * @param button Button configuration
       */
      addButton(button: DialogButton) {
        // Create footer if it doesn't exist
        let footer = component.structure.footer;

        if (!footer) {
          footer = document.createElement("div");
          footer.classList.add(component.getClass("dialog__footer"));

          // Apply footer alignment
          const alignment = component.config.footerAlignment || "right";
          if (alignment !== "right") {
            addClass(
              footer,
              `${component.getClass("dialog__footer")}--${alignment}`,
            );
          }

          component.element.appendChild(footer);
          component.structure.footer = footer;
        }

        // Add the button
        addButton(footer, button, component, getComponent);
      },

      /**
       * Removes a button by index or text
       * @param indexOrText Button index or text
       */
      removeButton(indexOrText: number | string) {
        const numeric = typeof indexOrText === "number";
        const index = numeric ? indexOrText : buttonRecords.findIndex(
          (button) => button.config.text === indexOrText,
        );
        if (numeric ? index >= 0 && index < buttonRecords.length : index !== -1) {
          const button = buttonRecords[index];
          button.instance.destroy();
          buttonRecords.splice(index, 1);
        }

        // If no buttons left, remove footer
        if (buttonRecords.length === 0 && component.structure.footer) {
          component.element.removeChild(component.structure.footer);
          component.structure.footer = null;
        }
      },

      /**
       * Gets all footer buttons
       * @returns Array of button configurations
       */
      getButtons() {
        return buttonRecords.map((button) => button.config);
      },

      /**
       * Sets footer alignment
       * @param alignment Footer alignment
       */
      setFooterAlignment(alignment: string) {
        const footer = component.structure.footer;
        // Captured: the guard below narrows here, but property narrowing does
        // not reach inside the callbacks that follow.
        if (!footer) return;

        // Only non-default alignments have modifier classes
        const ALL_ALIGNMENTS = ["left", "center", "space-between"];

        // Remove existing alignment classes
        ALL_ALIGNMENTS.forEach((align) => {
          removeClass(
            footer,
            `${component.getClass("dialog__footer")}--${align}`,
          );
        });

        // Add new alignment class if not right (default)
        if (alignment !== "right") {
          addClass(
            footer,
            `${component.getClass("dialog__footer")}--${alignment}`,
          );
        }
      },
    },
  };
};

/**
 * Adds size management features to dialog
 * @returns Component enhancer with size features
 */
export const withSize =
  (adaptive = false) =>
  <C extends DialogStructured>(
    component: C,
  ): C & Pick<ApiOptions, "size"> => {
  let currentSize: string = component.config.size || "medium";
  return {
    ...component,
    size: {
      /**
       * Sets dialog size
       * @param size Size variant
       */
      setSize(size: string) {
        const active = adaptive ? activeElementOf(component.element) : null;
        const hadFocus = active && component.element.contains(active);
        const prefix = `${component.getClass("dialog")}--`;
        // Define all possible sizes
        const ALL_SIZES = [
          "small",
          "medium",
          "large",
          "fullwidth",
          "fullscreen",
        ];

        // Remove existing size classes (including any prior unknown size)
        if (currentSize && currentSize !== "medium") {
          removeClass(component.element, `${prefix}${currentSize}`);
        }
        ALL_SIZES.forEach((sizeValue) => {
          removeClass(component.element, `${prefix}${sizeValue}`);
        });

        // Add new size class if not medium (default)
        if (size !== "medium") {
          addClass(component.element, `${prefix}${size}`);
        }
        currentSize = size;

        // The hero icon and its centered layout belong to the basic dialog;
        // a full-screen dialog leads with its close affordance. Keep the
        // wrapper (and a caller node inside it) across size changes.
        const showIcon = Boolean(component.config.icon) && size !== "fullscreen";
        const header = component.structure.header;
        const headerContent = header.querySelector(
          `.${component.getClass("dialog__header-content")}`,
        );
        if (showIcon) {
          let icon = component.structure.icon;
          if (!icon) {
            icon = createDialogIcon(component, component.config.icon!);
            component.structure.icon = icon;
          }
          if (icon.parentElement !== header) header.insertBefore(icon, headerContent);
          addClass(component.element, `${component.getClass("dialog")}--with-icon`);
        } else {
          component.structure.icon?.remove();
          removeClass(component.element, `${component.getClass("dialog")}--with-icon`);
        }
        if (adaptive) {
          component.element.setAttribute("role", component.config.role ?? roleForDialogSize(size));
          component.structure.setCloseButton(component.config.closeButton ?? size === "fullscreen");
          if (hadFocus && !active.isConnected) {
            (tabStops(component.element)[0] ?? component.element).focus({ preventScroll: true });
          }
        }
      },
    },
  };
};

/**
 * Adds confirmation dialog features
 * @returns Component enhancer with confirm feature
 */
export const withConfirm =
  () =>
  // The other features' sub-objects, every one of them installed before this
  // runs. Named through ApiOptions so there is one description of them.
  <C extends DialogStructured &
    Omit<ApiOptions, "events" | "lifecycle"> & {
      _buttons: DialogButtonRecord[];
    }>(
    component: C,
  ) => {
  return {
    ...component,
    confirm(options: DialogConfirmOptions): Promise<boolean> {
      return new Promise((resolve) => {
        const {
          title = "Confirm",
          message,
          confirmText = "Yes",
          cancelText = "No",
          // Use string literals directly
          confirmVariant = "filled",
          cancelVariant = "text",
          size = "small",
        } = options;

        // Set dialog properties. The message is text: escaped, so a message
        // carrying user input can't inject markup.
        component.content.setTitle(title);
        const text = document.createElement("p");
        text.textContent = message;
        component.content.setContent(text.outerHTML);
        component.size.setSize(size);

        // Clear existing buttons
        component._buttons.forEach((button) => button.instance.destroy());
        component._buttons = [];

        // Settles once: a button's answer, or false when the dialog closes
        // any other way (Escape, the scrim, close()). It never resolved then,
        // and the promise hung.
        let settled = false;
        const settle = (answer: boolean): void => {
          if (settled) return;
          settled = true;
          component.off("close", onClose);
          resolve(answer);
        };
        const onClose = (): void => settle(false);
        component.on("close", onClose);

        // The dismissing action first, the confirming one last, as M3 orders
        // a dialog's actions
        component.buttons.addButton({
          text: cancelText,
          variant: cancelVariant,
          onClick: () => settle(false),
        });

        component.buttons.addButton({
          text: confirmText,
          variant: confirmVariant,
          onClick: () => settle(true),
        });

        // Open the dialog
        component.visibility.open();
      });
    },
  };
};
