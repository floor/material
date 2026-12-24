// src/components/tooltip/api.ts
import { holdContains, holdSuppressesTooltip, holdSurface, isHoldSurface, registerHold, type HoldPoint } from "../../core/dom/hold";
import { compat } from "../../compat/hooks";
import {
  TooltipAction,
  TooltipComponent,
  TooltipConfig,
  TOOLTIP_POSITIONS,
  TooltipPosition,
  DEFAULT_ARROW_SIZE,
  DEFAULT_OFFSET,
} from "./types";
import { TOOLTIP_DEFAULTS } from "./constants";
import { hideFromTopLayer, showInTopLayer } from "../../core/dom/layer";
import { addIdRef, removeIdRef } from "../../core/dom/attributes";
import { effectiveZoom } from "../../core/dom/zoom";
import { shadowHost } from "../../core/dom/shadow-host";
import { PREFIX } from "../../core/config";
import type { TooltipActionBuilder } from "./action";

/** The tooltip's exit transition in the stylesheet, in milliseconds */
const EXIT_DURATION = 150;

const activeTooltip = new WeakMap<Document, () => void>();

interface ApiOptions {
  lifecycle: {
    destroy: () => void;
  };
}

interface ComponentWithElements {
  element: HTMLElement;
  getClass: (name: string) => string;
}

/**
 * Enhances a tooltip component with API methods
 * @param {ApiOptions} options - API configuration options
 * @returns {Function} Higher-order function that adds API methods to component
 * @internal This is an internal utility for the Tooltip component
 */
export const withAPI =
  ({ lifecycle }: ApiOptions, labelOnly = false, createAction?: TooltipActionBuilder) =>
  (component: ComponentWithElements): TooltipComponent => {
    // Set up internal state
    let target: HTMLElement | null = null;
    // Read from the component's config. These were constants, so position,
    // showDelay, hideDelay, showOnHover and showOnFocus -- all documented
    // options -- had no effect, and getPosition() reported bottom whatever the
    // tooltip was created with.
    const config = (component as { config?: Partial<TooltipConfig> }).config ?? {};
    let position = (config.position ?? TOOLTIP_DEFAULTS.POSITION) as TooltipPosition;
    let isVisible = false;
    let showTimer: number | null = null;
    let hideTimer: number | null = null;
    const showDelay = config.showDelay ?? TOOLTIP_DEFAULTS.SHOW_DELAY;
    const hideDelay = config.hideDelay ?? TOOLTIP_DEFAULTS.HIDE_DELAY;
    const showOnFocus = config.showOnFocus !== false;
    const showOnHover = config.showOnHover !== false;
    // A top-layer tooltip renders after its target as a popover="manual"
    // element, placed in viewport coordinates
    const topLayer = config.layer === "top";
    const ownerDocument = component.element.ownerDocument;
    const baseClass = component.getClass("tooltip");
    const supersededClass = `${baseClass}--superseded`;
    let exitTimer: number | null = null;
    let labelHovered = false;
    let currentText = config.text ?? "";
    let currentSubhead = config.subhead ?? "";
    let currentActions: ReadonlyArray<TooltipAction> = config.actions ? [...config.actions] : [];
    let actionCleanups: Array<() => void> = [];
    const clearActionListeners = () => {
      for (const cleanup of actionCleanups) cleanup();
      actionCleanups = [];
    };
    if (labelOnly) component.element.style.pointerEvents = "none";
    const releaseActive = () => {
      if (activeTooltip.get(ownerDocument) === supersede) activeTooltip.delete(ownerDocument);
    };
    const supersede = () => {
      // A replacement enters without overlapping the outgoing surface's fade.
      component.element.classList.add(supersededClass);
      api.hide(true);
    };

    // aria-describedby is a list. Add and remove only this tooltip's id, so an
    // existing description survives and a previous target stops pointing here.
    const describe = (el: HTMLElement) => addIdRef(el, "aria-describedby", component.element.id);
    const undescribe = (el: HTMLElement) => removeIdRef(el, "aria-describedby", component.element.id);

    let arrowElement = config.caret === true ? document.createElement("div") : null;
    if (arrowElement) {
      arrowElement.className = `${component.getClass("tooltip")}__arrow`;
      component.element.appendChild(arrowElement);
    }
    let offset = arrowElement ? DEFAULT_ARROW_SIZE : DEFAULT_OFFSET;

    // Add to body (but hidden initially). A top-layer tooltip waits for its
    // target, and as a closed popover it renders nothing until shown.
    const setInert = (inert: boolean) => {
      if (inert) component.element.setAttribute("inert", "");
      else component.element.removeAttribute("inert");
    };
    if (topLayer) component.element.setAttribute("popover", "manual");
    else document.body.appendChild(component.element);
    component.element.setAttribute("aria-hidden", "true");
    setInert(true);

    /**
     * Calculate position based on target element and desired position
     */
    const calculatePosition = (): {
      top: number;
      left: number;
      arrowPosition?: string;
    } => {
      if (!target) return { top: 0, left: 0 };
      const surface = component.element;
      const zoom = effectiveZoom(target);
      const surfaceZoom = effectiveZoom(surface);
      // A surface on the body can be outside the target's zoomed subtree.
      // Replace just its own zoom factor to match the target's effective zoom.
      if (surfaceZoom !== zoom) {
        const ownZoom = Number(getComputedStyle(surface).zoom) || 1;
        surface.style.zoom = String(ownZoom * zoom / surfaceZoom);
      }

      // A fixed-width auto-sized surface can shrink against the viewport when
      // its previous left position is near the right edge. Measure it at the
      // viewport origin before placing it again. This happens in one task, so
      // there is no visible intermediate position.
      surface.style.left = "0px";
      // The computed width/height give the fractional layout size. The
      // offsetWidth/offsetHeight this used to read round to integers per the
      // CSSOM, so a text-sized surface measured a fraction of a pixel narrow
      // and its far edge -- the one facing the target on left/right
      // placements, the one a clamp holds at the viewport edge -- sat off by
      // that fraction. Computed size, unlike getBoundingClientRect, also
      // ignores the entrance scale.
      const styles = getComputedStyle(surface);
      const tooltipWidth = parseFloat(styles.width);
      const tooltipHeight = parseFloat(styles.height);
      // Rects are zoomed viewport pixels. The fixed surface's styles,
      // dimensions and gap are local pixels, so convert the rect once.
      const rect = target.getBoundingClientRect();
      const targetRect = zoom === 1 ? rect : {
        top: rect.top / zoom,
        right: rect.right / zoom,
        bottom: rect.bottom / zoom,
        left: rect.left / zoom,
        width: rect.width / zoom,
        height: rect.height / zoom,
      };

      let top = 0;
      let left = 0;

      // Calculate position based on position value. Only the box is placed
      // here; the arrow class is derived after any collision adjustment.
      // The placement axis offsets the surface from the target's near or
      // far edge; the cross axis aligns start (0), centre (half) or end.
      // An unknown position reads as bottom, as the switch's default did.
      const [side, anchor] = position.split("-");
      const vertical = side !== "left" && side !== "right";
      // start/end are logical: on the top and bottom sides they mirror with
      // the target's computed direction. The left/right placements state a
      // physical side, and their vertical anchor stays physical too.
      const rtl = vertical && getComputedStyle(target).direction === "rtl";
      let align = anchor === "start" ? 0 : anchor === "end" ? 1 : 0.5;
      if (rtl) align = anchor === "start" ? 1 : anchor === "end" ? 0 : 0.5;
      if (vertical) {
        top = side === "top"
          ? targetRect.top - tooltipHeight - offset
          : targetRect.bottom + offset;
        left = targetRect.left + (targetRect.width - tooltipWidth) * align;
      } else {
        left = side === "left"
          ? targetRect.left - tooltipWidth - offset
          : targetRect.right + offset;
        top = targetRect.top + (targetRect.height - tooltipHeight) * align;
      }

      // Collision. The spec names no behaviour for it, so the surface stays
      // on screen and its arrow keeps meeting the target: a surface that
      // would cross the viewport on its placement axis flips to the other
      // side, and a cross-axis clamp re-anchors the arrow to the first anchor
      // that still overlaps the target. The class is then derived from where
      // the surface actually sits, so no adjustment can leave it stale.
      const windowWidth = window.innerWidth / zoom;
      const windowHeight = window.innerHeight / zoom;
      // The arrow class follows the resolved align, not the requested anchor:
      // the -start/-end arrows sit at physical left/right in the stylesheet,
      // so in RTL the mirrored align needs the opposite suffix.
      let suffix = align === 0 ? "-start" : align === 1 ? "-end" : "";

      // The placement axis: flip when the surface does not fit.
      if (vertical) {
        if (top < 0) top = targetRect.bottom + offset;
        else if (top + tooltipHeight > windowHeight) {
          top = targetRect.top - tooltipHeight - offset;
        }
      }

      // The cross axis: clamp inside the viewport. The clamps are no-ops in
      // range; the flags, read before clamping, say whether one fired.
      const clampedX = left < 0 || left + tooltipWidth > windowWidth;
      const clampedY = top < 0 || top + tooltipHeight > windowHeight;
      left = Math.max(0, Math.min(windowWidth - tooltipWidth, left));
      top = Math.max(0, Math.min(windowHeight - tooltipHeight, top));
      if (!arrowElement) return { top, left };

      // Re-anchor: the arrow's 16px span sits 8px inside either edge of the
      // surface, or centred. When the cross axis clamped, the first anchor
      // whose span still overlaps the target replaces the requested one;
      // mid-viewport nothing clamps and the requested anchor stands.
      if (vertical ? clampedX : clampedY) {
        const from = vertical ? left : top;
        const size = vertical ? tooltipWidth : tooltipHeight;
        const targetFrom = vertical ? targetRect.left : targetRect.top;
        const targetTo = vertical ? targetRect.right : targetRect.bottom;
        const spanAt = [from + 8, from + size / 2 - 8, from + size - 24];
        const meet = spanAt.findIndex((x: number) => x + 16 > targetFrom && x < targetTo);
        suffix = ["-start", "", "-end"][meet < 0 ? 2 : meet]!;
      }

      // The side the arrow points from: the surface sits on the opposite
      // side of the target from where the class points. Derived from where
      // the surface ended up, so a flip or clamp cannot leave it stale.
      return {
        top,
        left,
        arrowPosition: (vertical
          ? top + tooltipHeight <= targetRect.top
            ? "bottom"
            : "top"
          : left + tooltipWidth <= targetRect.left
            ? "right"
            : "left") + suffix,
      };
    };

    /**
     * Handle events on target element
     */
    let disposeHold: (() => void) | undefined;
    const addTargetEvents = (targetEl: HTMLElement) => {
      if (showOnHover || showOnFocus) disposeHold = registerHold(targetEl, {
        kind: "tooltip",
        resolve(_event, path) {
          if (!isHoldSurface(targetEl, path)) return null;
          const pressed = path.find(node => (node as Element | undefined)?.nodeType === 1) as Element;
          const id = targetEl.id;
          const surface = holdSurface(targetEl);
          const rowId = surface.getAttribute("data-id");
          return {
            target: targetEl,
            valid: () => target === targetEl && targetEl.isConnected &&
              !targetEl.closest(":disabled,[inert],[hidden],[aria-disabled=true]") &&
              targetEl.id === id && holdSurface(targetEl) === surface &&
              surface.getAttribute("data-id") === rowId &&
              holdContains(targetEl, pressed) && isHoldSurface(targetEl, path),
            commit: showTouch,
            cancel: dismiss,
          };
        },
      });
      if (showOnHover) {
        targetEl.addEventListener("mouseenter", handleTargetMouseEnter);
        targetEl.addEventListener("mouseleave", handleTargetMouseLeave);
      }

      if (showOnFocus) {
        targetEl.addEventListener("focus", handleTargetFocus);
        targetEl.addEventListener("blur", handleTargetBlur);
      }

      // Press on any anchor, the click that follows, and Enter or Space.
      targetEl.addEventListener("pointerdown", press);
      targetEl.addEventListener("click", handleClick);
      targetEl.addEventListener("keydown", handleKeyDown);
    };

    const removeTargetEvents = (targetEl: HTMLElement) => {
      if (targetEl) {
        disposeHold?.();
        disposeHold = undefined;
        targetEl.removeEventListener("mouseenter", handleTargetMouseEnter);
        targetEl.removeEventListener("mouseleave", handleTargetMouseLeave);
        targetEl.removeEventListener("focus", handleTargetFocus);
        targetEl.removeEventListener("blur", handleTargetBlur);
        targetEl.removeEventListener("pointerdown", press);
        targetEl.removeEventListener("click", handleClick);
        targetEl.removeEventListener("keydown", handleKeyDown);
      }
    };

    // Event handlers
    const handleTargetMouseEnter = () => {
      // Re-entering the trigger cancels a pending hide. show() clears that
      // timer, so the tooltip stays up instead of closing on the old deadline.
      if (touchExpiry === undefined) api.show();
    };
    const handleTargetMouseLeave = () => {
      // A touch release can change the mouse hover target before its click.
      if (touchExpiry === undefined && !(labelOnly && target?.matches(":focus"))) api.hide();
    };

    // A visual copy of the trigger's name lets clicks reach controls below
    // it. Track the painted box to keep it hoverable without hit testing it.
    const handleLabelPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !target) return;
      const { left, right, top, bottom } = component.element.getBoundingClientRect();
      const hovering = (left <= event.clientX && event.clientX <= right && top <= event.clientY && event.clientY <= bottom)
        || event.composedPath().includes(target);
      if (hovering && hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      } else if (!hovering && labelHovered && !target.matches(":focus")) {
        api.hide();
      }
      labelHovered = hovering;
    };

    const getActionElements = (): HTMLElement[] =>
      currentActions.length > 0
        ? Array.from(component.element.querySelectorAll<HTMLElement>(`.${baseClass}__action`))
        : [];

    const hasFocusInsideTooltip = (): boolean => {
      const root = component.element.getRootNode() as Document | ShadowRoot;
      const active = root.activeElement;
      return active instanceof Node && component.element.contains(active);
    };

    const isTooltipOrShadowHost = (node: Node | null): boolean => {
      if (!node) return false;
      if (component.element.contains(node)) return true;
      let host = shadowHost(component.element.getRootNode());
      while (host) {
        if (host === node) return true;
        host = shadowHost(host.getRootNode());
      }
      return false;
    };

    // WCAG 1.4.13: the pointer can move from the target onto the tooltip and
    // rest there without it disappearing, and leaving the tooltip hides it as
    // leaving the target does
    const handleTooltipMouseEnter = () => {
      if (isVisible && hideTimer !== null) api.show(true);
    };
    const handleTooltipMouseLeave = () => {
      if (isVisible && !hasFocusInsideTooltip()) api.hide();
    };
    let pointerInTooltip = false;
    let rebuildingContent = false;
    let suppressFocusShow = false;
    const focusTargetQuietly = () => {
      if (!target) return;
      suppressFocusShow = true;
      try {
        target.focus();
      } finally {
        suppressFocusShow = false;
      }
    };
    const handleTooltipPointerDown = () => {
      pointerInTooltip = true;
    };
    const handleTooltipFocusOut = (event: FocusEvent) => {
      if (!isVisible || rebuildingContent) return;
      const next = event.relatedTarget as Node | null;
      if (next && (component.element.contains(next) || next === target)) return;
      api.hide(true);
    };
    const handleTooltipKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab" && target) {
        const actions = getActionElements();
        const root = component.element.getRootNode() as Document | ShadowRoot;
        if (event.shiftKey && actions.length > 0 && root.activeElement === actions[0]) {
          event.preventDefault();
          target.focus();
        } else if (!event.shiftKey && actions.length > 0 && root.activeElement === actions[actions.length - 1]) {
          // Return focus to the target and hide without preventDefault() so the
          // browser's native Tab order moves cleanly to the next control after
          // target (including across custom-element shadow roots, radio groups,
          // and disabled fieldsets).
          api.hide(true);
          focusTargetQuietly();
        }
      }
    };
    component.element.addEventListener("pointerdown", handleTooltipPointerDown);
    component.element.addEventListener("mouseenter", handleTooltipMouseEnter);
    component.element.addEventListener("mouseleave", handleTooltipMouseLeave);
    component.element.addEventListener("focusout", handleTooltipFocusOut);
    component.element.addEventListener("keydown", handleTooltipKeyDown);

    // WCAG 1.4.13: Escape dismisses the tooltip without moving focus when
    // focus is on the trigger, and returns focus to the trigger when focus is
    // inside a rich tooltip's action buttons.
    const handleDocumentKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && (isVisible || (labelOnly && showTimer !== null))) {
        const returnFocus = hasFocusInsideTooltip();
        api.hide(true);
        if (returnFocus) focusTargetQuietly();
      }
    };
    // https://m3.material.io/components/tooltips/guidelines (2026-11-09):
    // "Tooltips shouldn't cover the parent element." A press hides any
    // anchor. The focus that press causes is ignored until the pointer is
    // released; a later hover, or a keyboard focus after release, may show.
    let pressed = false;
    let touchExpiry: number | undefined;
    let touchPoint: HoldPoint | undefined;
    const menuOpen = () => target?.getAttribute("aria-expanded") === "true";
    const dismiss = () => api.hide(true);
    const dismissOutsideTouch = (event: PointerEvent) => {
      if (!event.composedPath().includes(component.element)) dismiss();
    };
    const touchWindow = ownerDocument.defaultView ?? window;
    const clearTouch = () => {
      touchWindow.clearTimeout(touchExpiry);
      touchExpiry = undefined;
      touchPoint = undefined;
      ownerDocument.removeEventListener("pointerdown", dismissOutsideTouch, true);
    };
    const showTouch = (point: HoldPoint) => {
      api.show(true);
      if (!isVisible) return;
      touchPoint = point;
      touchExpiry = touchWindow.setTimeout(dismiss, 1500);
      ownerDocument.addEventListener("pointerdown", dismissOutsideTouch, true);
    };
    const press = () => {
      pressed = true;
      dismiss();
    };
    const release = () => {
      pressed = false;
      pointerInTooltip = false;
    };
    const handleClick = (event: MouseEvent) => {
      // Let the anchor's action run without dismissing a just-opened touch tip.
      if (touchPoint && event.detail > 0 && Math.hypot(event.clientX - touchPoint.clientX, event.clientY - touchPoint.clientY) <= 8) return;
      dismiss();
    };
    // Capture so a pointerup dispatched on the anchor reaches us, including
    // one released outside the anchor.
    ownerDocument.addEventListener("pointerup", release, true);
    ownerDocument.addEventListener("pointercancel", release, true);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab" && !event.shiftKey && isVisible) {
        const actions = getActionElements();
        if (actions.length > 0) {
          event.preventDefault();
          actions[0]!.focus();
          return;
        }
      }
      if (event.key === "Enter" || event.key === " ") dismiss();
    };
    const handleTargetFocus = () => {
      if (!pressed && !suppressFocusShow && touchExpiry === undefined) api.show();
    };
    // Keyboard dismissal is immediate. The 1.5 s wait is only after the pointer
    // leaves the target region; Escape already hides at once, and so does blur
    // unless focus moves into a rich tooltip's action buttons.
    const handleTargetBlur = (event: FocusEvent) => {
      if (pointerInTooltip || isTooltipOrShadowHost(event.relatedTarget as Node | null)) return;
      if (!labelOnly || (!labelHovered && !target?.matches(":hover"))) api.hide(true);
    };

    // Create the API object
    const renderContent = (rebuildActions = true) => {
      const structured = Boolean(currentSubhead || currentActions.length > 0);
      const anchor = arrowElement?.parentNode === component.element ? arrowElement : null;
      const insert = (node: Node) => {
        if (anchor) component.element.insertBefore(node, anchor);
        else component.element.appendChild(node);
      };

      const syncAccessibleDescription = () => {
        if (!structured) {
          component.element.removeAttribute("aria-label");
          return;
        }
        const desc = [currentSubhead.trim(), currentText.trim()].filter(Boolean).join(". ");
        if (desc) component.element.setAttribute("aria-label", desc);
        else component.element.removeAttribute("aria-label");
      };

      // Update subhead / supporting text in place when structured DOM already
      // exists so calling setText() or setSubhead() from an action handler does
      // not detach the focused action button.
      const existingActionsRow = component.element.querySelector<HTMLElement>(`.${baseClass}__actions`);
      const existingSubhead = component.element.querySelector<HTMLElement>(`.${baseClass}__subhead`);
      const existingBody = component.element.querySelector<HTMLElement>(`.${baseClass}__supporting-text`);
      if (!rebuildActions && structured && (existingActionsRow || existingSubhead || existingBody)) {
        if (currentSubhead) {
          if (existingSubhead) {
            existingSubhead.textContent = currentSubhead;
          } else {
            const heading = ownerDocument.createElement("div");
            heading.className = `${baseClass}__subhead`;
            heading.setAttribute("role", "heading");
            heading.setAttribute("aria-level", "3");
            heading.textContent = currentSubhead;
            const before = existingBody ?? existingActionsRow ?? anchor;
            if (before) component.element.insertBefore(heading, before);
            else component.element.appendChild(heading);
          }
        } else if (existingSubhead) {
          existingSubhead.remove();
        }
        if (currentText) {
          if (existingBody) {
            existingBody.textContent = currentText;
          } else {
            const body = ownerDocument.createElement("div");
            body.className = `${baseClass}__supporting-text`;
            body.textContent = currentText;
            const before = existingActionsRow ?? anchor;
            if (before) component.element.insertBefore(body, before);
            else component.element.appendChild(body);
          }
        } else if (existingBody) {
          existingBody.remove();
        }
        syncAccessibleDescription();
        if (isVisible) api.updatePosition();
        return;
      }

      // Preserve focus index if rebuilding actions while an action is focused.
      // Guard handleTooltipFocusOut while removing the focused button so
      // Chromium's synchronous focusout does not hide/inert the surface before
      // focus is restored to the replacement action button.
      const hadFocusInside = hasFocusInsideTooltip();
      let focusedActionIndex = -1;
      if (hadFocusInside) {
        const prevActions = Array.from(component.element.querySelectorAll<HTMLElement>(`.${baseClass}__action`));
        const root = component.element.getRootNode() as Document | ShadowRoot;
        focusedActionIndex = prevActions.indexOf(root.activeElement as HTMLElement);
      }

      rebuildingContent = true;
      try {
        clearActionListeners();
        // Clear existing content, stopping at the arrow.
        //
        // firstChild reaches null when the arrow is no longer a child, which
        // is what happens to any tooltip whose element has been emptied. The
        // loop then called removeChild(null) and threw; guarding it alone only
        // moves the throw to insertBefore, since the arrow it anchors to is
        // gone too. So the anchor is checked as well, and content is appended
        // when there is nothing to insert before. The arrow is not recreated:
        // whatever removed it meant to.
        while (
          component.element.firstChild &&
          component.element.firstChild !== arrowElement
        ) {
          component.element.removeChild(component.element.firstChild);
        }

        if (!structured) {
          insert(ownerDocument.createTextNode(currentText));
        } else {
          if (currentSubhead) {
            const heading = ownerDocument.createElement("div");
            heading.className = `${baseClass}__subhead`;
            heading.setAttribute("role", "heading");
            heading.setAttribute("aria-level", "3");
            heading.textContent = currentSubhead;
            insert(heading);
          }
          if (currentText) {
            const body = ownerDocument.createElement("div");
            body.className = `${baseClass}__supporting-text`;
            body.textContent = currentText;
            insert(body);
          }
          if (currentActions.length > 0) {
            const row = ownerDocument.createElement("div");
            row.className = `${baseClass}__actions`;
            const prefix = config.prefix || PREFIX;
            for (const action of currentActions) {
              if (createAction) {
                const built = createAction(action, prefix, baseClass, ownerDocument);
                actionCleanups.push(built.destroy);
                row.appendChild(built.element);
                continue;
              }
              const el = action.href
                ? ownerDocument.createElement("a")
                : ownerDocument.createElement("button");
              el.className = `${baseClass}__action`;
              if (action.href) {
                (el as HTMLAnchorElement).href = action.href;
              } else {
                (el as HTMLButtonElement).type = "button";
              }
              el.textContent = action.label;
              if (action.onClick) {
                const onClick = action.onClick;
                const handler: EventListener = (event) => onClick(event as MouseEvent);
                el.addEventListener("click", handler);
                actionCleanups.push(() => el.removeEventListener("click", handler));
              }
              row.appendChild(el);
            }
            insert(row);
            if (focusedActionIndex >= 0) {
              const nextActions = getActionElements();
              nextActions[Math.min(focusedActionIndex, nextActions.length - 1)]?.focus();
            }
          }
        }
      } finally {
        rebuildingContent = false;
      }

      if (hadFocusInside && currentActions.length === 0) {
        api.hide(true);
        focusTargetQuietly();
      }

      syncAccessibleDescription();
      if (isVisible) {
        api.updatePosition();
      }
    };

    const api: TooltipComponent = {
      element: component.element,
      target,
      lifecycle,

      getClass: component.getClass,

      setText(text) {
        currentText = text;
        renderContent(false);
        return this;
      },

      getText() {
        if (currentSubhead || currentActions.length > 0) {
          return currentText;
        }
        // Return text content excluding the arrow element
        const clone = component.element.cloneNode(true) as HTMLElement;
        const arrowClone = clone.querySelector(
          `.${component.getClass("tooltip")}__arrow`
        );
        if (arrowClone) {
          arrowClone.remove();
        }
        return clone.textContent || "";
      },

      setSubhead(subhead) {
        currentSubhead = subhead ?? "";
        renderContent(false);
        return this;
      },

      setActions(actions) {
        currentActions = actions ? [...actions] : [];
        renderContent(true);
        return this;
      },

      setPosition(newPosition) {
        // Update position value
        position = newPosition;

        // Update position class
        const baseClass = component.getClass("tooltip");

        // Remove existing position classes
        const positionClasses = Object.values(TOOLTIP_POSITIONS).map(
          (p) => `${baseClass}--${p}`
        );
        component.element.classList.remove(...positionClasses);

        // Add new position class
        component.element.classList.add(`${baseClass}--${newPosition}`);

        // Update position if visible
        if (isVisible) {
          this.updatePosition();
        }

        return this;
      },

      getPosition() {
        return position;
      },

      setTarget(newTarget) {
        if (touchExpiry === undefined) clearTouch();
        else dismiss();
        // Remove events from old target
        if (target) {
          removeTargetEvents(target);
          if (!labelOnly) undescribe(target);
        }

        // Set new target
        target = newTarget;
        this.target = newTarget;

        // Set target's aria attributes
        if (!labelOnly) describe(target);

        // A top-layer tooltip goes after its target, in the target's tree,
        // unless its owner already placed it
        if (topLayer && !component.element.isConnected && target.parentNode) {
          target.after(component.element);
        }

        // Add events to new target
        addTargetEvents(target);

        // Update position if visible
        if (isVisible) {
          this.updatePosition();
        }

        return this;
      },

      show(immediate = false) {
        // An open menu stays uncovered. A show already waiting is caught
        // again when its callback runs: the menu may have opened since.
        if (!target || menuOpen() || holdSuppressesTooltip(target)) return this;
        clearTouch();

        // Clear any existing timers
        if (showTimer !== null) {
          window.clearTimeout(showTimer);
          showTimer = null;
        }

        if (hideTimer !== null) {
          window.clearTimeout(hideTimer);
          hideTimer = null;
        }

        const showTooltip = () => {
          showTimer = null;
          if (!target || menuOpen() || holdSuppressesTooltip(target)) {
            if (labelOnly && !isVisible) document.removeEventListener("keydown", handleDocumentKeydown);
            return this;
          }
          if (compat) {
            arrowElement = compat.caret(target, component.element, arrowElement, config);
            offset = arrowElement ? DEFAULT_ARROW_SIZE : DEFAULT_OFFSET;
          }

          if (exitTimer !== null) window.clearTimeout(exitTimer);
          exitTimer = null;

          const wasSuperseded = component.element.classList.contains(supersededClass);
          component.element.classList.remove(supersededClass);
          if (topLayer) {
            if (!component.element.isConnected) document.body.appendChild(component.element);
            showInTopLayer(component.element, { kind: "popover-manual" });
          }
          // Start the enter transition from the hidden style.
          if (topLayer || wasSuperseded) void component.element.offsetWidth;

          const previous = activeTooltip.get(ownerDocument);
          if (previous && previous !== supersede) previous();
          activeTooltip.set(ownerDocument, supersede);

          // Show the tooltip
          if (!labelOnly) component.element.setAttribute("aria-hidden", "false");
          setInert(false);
          component.element.classList.add(
            `${component.getClass("tooltip")}--visible`
          );
          isVisible = true;

          // Update position
          this.updatePosition();

          // Add resize listener. The scroll listener captures: scroll events
          // do not bubble, so a target inside a scrollable container scrolls
          // without the window itself ever scrolling, and only a capturing
          // window listener sees it to reposition the fixed surface.
          window.addEventListener("resize", handleWindowResize);
          window.addEventListener("scroll", handleWindowScroll, true);
          document.addEventListener("keydown", handleDocumentKeydown);
          if (labelOnly) ownerDocument.addEventListener("pointermove", handleLabelPointerMove, true);
        };

        if (immediate) {
          showTooltip();
        } else {
          if (labelOnly) document.addEventListener("keydown", handleDocumentKeydown);
          showTimer = window.setTimeout(showTooltip, showDelay);
        }

        return this;
      },

      hide(immediate = false) {
        clearTouch();
        // Clear any existing timers
        if (hideTimer !== null) {
          window.clearTimeout(hideTimer);
          hideTimer = null;
        }

        if (showTimer !== null) {
          window.clearTimeout(showTimer);
          showTimer = null;
        }

        const hideTooltip = () => {
          // Hide the tooltip
          component.element.setAttribute("aria-hidden", "true");
          setInert(true);
          component.element.classList.remove(
            `${component.getClass("tooltip")}--visible`
          );
          isVisible = false;

          // Remove resize and scroll listeners
          window.removeEventListener("resize", handleWindowResize);
          window.removeEventListener("scroll", handleWindowScroll, true);
          document.removeEventListener("keydown", handleDocumentKeydown);
          if (labelOnly) {
            labelHovered = false;
            ownerDocument.removeEventListener("pointermove", handleLabelPointerMove, true);
          }

          // Keep the exiting surface available to a replacement until its
          // fade finishes. A native popover closes at the same point.
          if (topLayer || activeTooltip.get(ownerDocument) === supersede) {
            if (exitTimer !== null) window.clearTimeout(exitTimer);
            exitTimer = window.setTimeout(() => {
              exitTimer = null;
              if (isVisible) return;
              releaseActive();
              if (topLayer) hideFromTopLayer(component.element);
            }, EXIT_DURATION);
          }
        };

        if (immediate) {
          hideTooltip();
        } else {
          hideTimer = window.setTimeout(hideTooltip, hideDelay);
        }

        return this;
      },

      isVisible() {
        return isVisible;
      },

      updatePosition() {
        if (!target) return this;

        // Calculate position
        const { top, left, arrowPosition } = calculatePosition();

        // Update tooltip position. The coordinates are written unrounded: an
        // auto-sized surface has a fractional width, and rounding its position
        // shifts the offset by up to half a pixel -- and can push a
        // clamped surface half a pixel past the viewport edge it was clamped to.
        component.element.style.top = `${top}px`;
        component.element.style.left = `${left}px`;

        // Update arrow position
        if (arrowElement && arrowPosition) {
          // Remove existing arrow position classes
          arrowElement.className = `${component.getClass("tooltip")}__arrow`;
          // Add new position class
          arrowElement.classList.add(
            `${component.getClass("tooltip")}__arrow--${arrowPosition}`
          );
        }

        return this;
      },

      destroy() {
        clearActionListeners();
        clearTouch();
        // Clear timers
        if (showTimer !== null) {
          window.clearTimeout(showTimer);
        }

        if (hideTimer !== null) {
          window.clearTimeout(hideTimer);
        }

        if (exitTimer !== null) {
          window.clearTimeout(exitTimer);
        }
        releaseActive();

        // Remove target events
        if (target) {
          removeTargetEvents(target);
          if (!labelOnly) undescribe(target);
        }

        // Remove window events
        window.removeEventListener("resize", handleWindowResize);
        window.removeEventListener("scroll", handleWindowScroll, true);
        document.removeEventListener("keydown", handleDocumentKeydown);
        ownerDocument.removeEventListener("pointerup", release, true);
        ownerDocument.removeEventListener("pointercancel", release, true);
        if (labelOnly) ownerDocument.removeEventListener("pointermove", handleLabelPointerMove, true);
        component.element.removeEventListener("pointerdown", handleTooltipPointerDown);
        component.element.removeEventListener("mouseenter", handleTooltipMouseEnter);
        component.element.removeEventListener("mouseleave", handleTooltipMouseLeave);
        component.element.removeEventListener("focusout", handleTooltipFocusOut);
        component.element.removeEventListener("keydown", handleTooltipKeyDown);

        // Remove from DOM
        if (component.element.parentNode) {
          component.element.parentNode.removeChild(component.element);
        }

        // Call lifecycle destroy
        lifecycle.destroy();
      },
    };

    // Window event handlers
    const handleWindowResize = () => {
      api.updatePosition();
    };

    const handleWindowScroll = () => {
      api.updatePosition();
    };

    return api;
  };

export default withAPI;
