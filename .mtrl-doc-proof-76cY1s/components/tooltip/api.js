import { compat } from "../../compat/hooks.js";
import { TOOLTIP_POSITIONS, DEFAULT_ARROW_SIZE, DEFAULT_OFFSET, } from "./types.js";
import { TOOLTIP_DEFAULTS } from "./constants.js";
import { hideFromTopLayer, showInTopLayer } from "../../core/dom/layer.js";
import { effectiveZoom } from "../../core/dom/zoom.js";
const EXIT_DURATION = 150;
const activeTooltip = new WeakMap();
export const withAPI = ({ lifecycle }, labelOnly = false) => (component) => {
    let target = null;
    const config = component.config ?? {};
    let position = (config.position ?? TOOLTIP_DEFAULTS.POSITION);
    let isVisible = false;
    let showTimer = null;
    let hideTimer = null;
    const showDelay = config.showDelay ?? TOOLTIP_DEFAULTS.SHOW_DELAY;
    const hideDelay = config.hideDelay ?? TOOLTIP_DEFAULTS.HIDE_DELAY;
    const showOnFocus = config.showOnFocus !== false;
    const showOnHover = config.showOnHover !== false;
    const topLayer = config.layer === "top";
    const ownerDocument = component.element.ownerDocument;
    const supersededClass = `${component.getClass("tooltip")}--superseded`;
    let exitTimer = null;
    let labelHovered = false;
    if (labelOnly)
        component.element.style.pointerEvents = "none";
    const releaseActive = () => {
        if (activeTooltip.get(ownerDocument) === supersede)
            activeTooltip.delete(ownerDocument);
    };
    const supersede = () => {
        component.element.classList.add(supersededClass);
        api.hide(true);
    };
    const describe = (el) => {
        const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
        if (!ids.includes(component.element.id))
            ids.push(component.element.id);
        el.setAttribute("aria-describedby", ids.join(" "));
    };
    const undescribe = (el) => {
        const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((id) => id && id !== component.element.id);
        if (ids.length)
            el.setAttribute("aria-describedby", ids.join(" "));
        else
            el.removeAttribute("aria-describedby");
    };
    let arrowElement = config.caret === true ? document.createElement("div") : null;
    if (arrowElement) {
        arrowElement.className = `${component.getClass("tooltip")}__arrow`;
        component.element.appendChild(arrowElement);
    }
    let offset = arrowElement ? DEFAULT_ARROW_SIZE : DEFAULT_OFFSET;
    if (topLayer)
        component.element.setAttribute("popover", "manual");
    else
        document.body.appendChild(component.element);
    component.element.setAttribute("aria-hidden", "true");
    const calculatePosition = () => {
        if (!target)
            return { top: 0, left: 0 };
        const surface = component.element;
        const zoom = effectiveZoom(target);
        const surfaceZoom = effectiveZoom(surface);
        if (surfaceZoom !== zoom) {
            const ownZoom = Number(getComputedStyle(surface).zoom) || 1;
            surface.style.zoom = String(ownZoom * zoom / surfaceZoom);
        }
        surface.style.left = "0px";
        const styles = getComputedStyle(surface);
        const tooltipWidth = parseFloat(styles.width);
        const tooltipHeight = parseFloat(styles.height);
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
        const [side, anchor] = position.split("-");
        const vertical = side !== "left" && side !== "right";
        const align = anchor === "start" ? 0 : anchor === "end" ? 1 : 0.5;
        if (vertical) {
            top = side === "top"
                ? targetRect.top - tooltipHeight - offset
                : targetRect.bottom + offset;
            left = targetRect.left + (targetRect.width - tooltipWidth) * align;
        }
        else {
            left = side === "left"
                ? targetRect.left - tooltipWidth - offset
                : targetRect.right + offset;
            top = targetRect.top + (targetRect.height - tooltipHeight) * align;
        }
        const windowWidth = window.innerWidth / zoom;
        const windowHeight = window.innerHeight / zoom;
        let suffix = anchor ? `-${anchor}` : "";
        if (vertical) {
            if (top < 0)
                top = targetRect.bottom + offset;
            else if (top + tooltipHeight > windowHeight) {
                top = targetRect.top - tooltipHeight - offset;
            }
        }
        const clampedX = left < 0 || left + tooltipWidth > windowWidth;
        const clampedY = top < 0 || top + tooltipHeight > windowHeight;
        left = Math.max(0, Math.min(windowWidth - tooltipWidth, left));
        top = Math.max(0, Math.min(windowHeight - tooltipHeight, top));
        if (!arrowElement)
            return { top, left };
        if (vertical ? clampedX : clampedY) {
            const from = vertical ? left : top;
            const size = vertical ? tooltipWidth : tooltipHeight;
            const targetFrom = vertical ? targetRect.left : targetRect.top;
            const targetTo = vertical ? targetRect.right : targetRect.bottom;
            const spanAt = [from + 8, from + size / 2 - 8, from + size - 24];
            const meet = spanAt.findIndex((x) => x + 16 > targetFrom && x < targetTo);
            suffix = ["-start", "", "-end"][meet < 0 ? 2 : meet];
        }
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
    const addTargetEvents = (targetEl) => {
        if (showOnHover) {
            targetEl.addEventListener("mouseenter", handleTargetMouseEnter);
            targetEl.addEventListener("mouseleave", handleTargetMouseLeave);
        }
        if (showOnFocus) {
            targetEl.addEventListener("focus", handleTargetFocus);
            targetEl.addEventListener("blur", handleTargetBlur);
        }
        targetEl.addEventListener("pointerdown", press);
        targetEl.addEventListener("click", handleClick);
        targetEl.addEventListener("keydown", handleKeyDown);
    };
    const removeTargetEvents = (targetEl) => {
        if (targetEl) {
            targetEl.removeEventListener("mouseenter", handleTargetMouseEnter);
            targetEl.removeEventListener("mouseleave", handleTargetMouseLeave);
            targetEl.removeEventListener("focus", handleTargetFocus);
            targetEl.removeEventListener("blur", handleTargetBlur);
            targetEl.removeEventListener("pointerdown", press);
            targetEl.removeEventListener("click", handleClick);
            targetEl.removeEventListener("keydown", handleKeyDown);
        }
    };
    const handleTargetMouseEnter = () => {
        if (touchExpiry === undefined)
            api.show();
    };
    const handleTargetMouseLeave = () => {
        if (touchExpiry === undefined && !(labelOnly && target?.matches(":focus")))
            api.hide();
    };
    const handleLabelPointerMove = (event) => {
        if (event.pointerType === "touch" || !target)
            return;
        const { left, right, top, bottom } = component.element.getBoundingClientRect();
        const hovering = (left <= event.clientX && event.clientX <= right && top <= event.clientY && event.clientY <= bottom)
            || event.composedPath().includes(target);
        if (hovering && hideTimer !== null) {
            window.clearTimeout(hideTimer);
            hideTimer = null;
        }
        else if (!hovering && labelHovered && !target.matches(":focus")) {
            api.hide();
        }
        labelHovered = hovering;
    };
    const handleTooltipMouseEnter = () => {
        if (isVisible && hideTimer !== null)
            api.show(true);
    };
    const handleTooltipMouseLeave = () => {
        if (isVisible)
            api.hide();
    };
    component.element.addEventListener("mouseenter", handleTooltipMouseEnter);
    component.element.addEventListener("mouseleave", handleTooltipMouseLeave);
    const handleDocumentKeydown = (event) => {
        if (event.key === "Escape" && (isVisible || (labelOnly && showTimer !== null)))
            api.hide(true);
    };
    let pressed = false;
    let touchPointer;
    let touchHold;
    let touchExpiry;
    const menuOpen = () => target?.getAttribute("aria-expanded") === "true";
    const dismiss = () => api.hide(true);
    const dismissOutsideTouch = (event) => {
        if (!event.composedPath().includes(component.element))
            dismiss();
    };
    const clearTouch = () => {
        window.clearTimeout(touchHold);
        window.clearTimeout(touchExpiry);
        touchPointer = touchHold = touchExpiry = undefined;
        document.removeEventListener("pointerdown", dismissOutsideTouch, true);
    };
    const press = (event) => {
        pressed = true;
        dismiss();
        if (event.pointerType !== "touch" || !event.isPrimary || !(showOnHover || showOnFocus))
            return;
        touchPointer = event.pointerId;
        touchHold = window.setTimeout(() => {
            api.show(true);
            if (!isVisible)
                return;
            touchExpiry = window.setTimeout(dismiss, 1500);
            document.addEventListener("pointerdown", dismissOutsideTouch, true);
        }, 500);
    };
    const release = (event) => {
        pressed = false;
        if (event.pointerId === touchPointer) {
            window.clearTimeout(touchHold);
            touchPointer = touchHold = undefined;
        }
    };
    const handleClick = (event) => {
        if (touchExpiry === undefined || event.pointerType !== "touch")
            dismiss();
    };
    document.addEventListener("pointerup", release, true);
    document.addEventListener("pointercancel", release, true);
    const handleKeyDown = (event) => {
        if (event.key === "Enter" || event.key === " ")
            dismiss();
    };
    const handleTargetFocus = () => {
        if (!pressed && touchExpiry === undefined)
            api.show();
    };
    const handleTargetBlur = () => {
        if (!labelOnly || (!labelHovered && !target?.matches(":hover")))
            api.hide(true);
    };
    const api = {
        element: component.element,
        target,
        lifecycle,
        getClass: component.getClass,
        setText(text) {
            const contentNode = document.createTextNode(text);
            while (component.element.firstChild &&
                component.element.firstChild !== arrowElement) {
                component.element.removeChild(component.element.firstChild);
            }
            if (arrowElement?.parentNode === component.element) {
                component.element.insertBefore(contentNode, arrowElement);
            }
            else {
                component.element.appendChild(contentNode);
            }
            if (isVisible) {
                this.updatePosition();
            }
            return this;
        },
        getText() {
            const clone = component.element.cloneNode(true);
            const arrowClone = clone.querySelector(`.${component.getClass("tooltip")}__arrow`);
            if (arrowClone) {
                arrowClone.remove();
            }
            return clone.textContent || "";
        },
        setPosition(newPosition) {
            position = newPosition;
            const baseClass = component.getClass("tooltip");
            const positionClasses = Object.values(TOOLTIP_POSITIONS).map((p) => `${baseClass}--${p}`);
            component.element.classList.remove(...positionClasses);
            component.element.classList.add(`${baseClass}--${newPosition}`);
            if (isVisible) {
                this.updatePosition();
            }
            return this;
        },
        getPosition() {
            return position;
        },
        setTarget(newTarget) {
            if (touchExpiry === undefined)
                clearTouch();
            else
                dismiss();
            if (target) {
                removeTargetEvents(target);
                if (!labelOnly)
                    undescribe(target);
            }
            target = newTarget;
            this.target = newTarget;
            if (!labelOnly)
                describe(target);
            if (topLayer && !component.element.isConnected && target.parentNode) {
                target.after(component.element);
            }
            addTargetEvents(target);
            if (isVisible) {
                this.updatePosition();
            }
            return this;
        },
        show(immediate = false) {
            if (menuOpen())
                return this;
            clearTouch();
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
                if (!target || menuOpen()) {
                    if (labelOnly && !isVisible)
                        document.removeEventListener("keydown", handleDocumentKeydown);
                    return this;
                }
                if (compat) {
                    arrowElement = compat.caret(target, component.element, arrowElement, config);
                    offset = arrowElement ? DEFAULT_ARROW_SIZE : DEFAULT_OFFSET;
                }
                if (exitTimer !== null)
                    window.clearTimeout(exitTimer);
                exitTimer = null;
                const wasSuperseded = component.element.classList.contains(supersededClass);
                component.element.classList.remove(supersededClass);
                if (topLayer) {
                    if (!component.element.isConnected)
                        document.body.appendChild(component.element);
                    showInTopLayer(component.element, { kind: "popover-manual" });
                }
                if (topLayer || wasSuperseded)
                    void component.element.offsetWidth;
                const previous = activeTooltip.get(ownerDocument);
                if (previous && previous !== supersede)
                    previous();
                activeTooltip.set(ownerDocument, supersede);
                if (!labelOnly)
                    component.element.setAttribute("aria-hidden", "false");
                component.element.classList.add(`${component.getClass("tooltip")}--visible`);
                isVisible = true;
                this.updatePosition();
                window.addEventListener("resize", handleWindowResize);
                window.addEventListener("scroll", handleWindowScroll, true);
                document.addEventListener("keydown", handleDocumentKeydown);
                if (labelOnly)
                    ownerDocument.addEventListener("pointermove", handleLabelPointerMove, true);
            };
            if (immediate) {
                showTooltip();
            }
            else {
                if (labelOnly)
                    document.addEventListener("keydown", handleDocumentKeydown);
                showTimer = window.setTimeout(showTooltip, showDelay);
            }
            return this;
        },
        hide(immediate = false) {
            clearTouch();
            if (hideTimer !== null) {
                window.clearTimeout(hideTimer);
                hideTimer = null;
            }
            if (showTimer !== null) {
                window.clearTimeout(showTimer);
                showTimer = null;
            }
            const hideTooltip = () => {
                component.element.setAttribute("aria-hidden", "true");
                component.element.classList.remove(`${component.getClass("tooltip")}--visible`);
                isVisible = false;
                window.removeEventListener("resize", handleWindowResize);
                window.removeEventListener("scroll", handleWindowScroll, true);
                document.removeEventListener("keydown", handleDocumentKeydown);
                if (labelOnly) {
                    labelHovered = false;
                    ownerDocument.removeEventListener("pointermove", handleLabelPointerMove, true);
                }
                if (topLayer || activeTooltip.get(ownerDocument) === supersede) {
                    if (exitTimer !== null)
                        window.clearTimeout(exitTimer);
                    exitTimer = window.setTimeout(() => {
                        exitTimer = null;
                        if (isVisible)
                            return;
                        releaseActive();
                        if (topLayer)
                            hideFromTopLayer(component.element);
                    }, EXIT_DURATION);
                }
            };
            if (immediate) {
                hideTooltip();
            }
            else {
                hideTimer = window.setTimeout(hideTooltip, hideDelay);
            }
            return this;
        },
        isVisible() {
            return isVisible;
        },
        updatePosition() {
            if (!target)
                return this;
            const { top, left, arrowPosition } = calculatePosition();
            component.element.style.top = `${top}px`;
            component.element.style.left = `${left}px`;
            if (arrowElement && arrowPosition) {
                arrowElement.className = `${component.getClass("tooltip")}__arrow`;
                arrowElement.classList.add(`${component.getClass("tooltip")}__arrow--${arrowPosition}`);
            }
            return this;
        },
        destroy() {
            clearTouch();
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
            if (target) {
                removeTargetEvents(target);
                if (!labelOnly)
                    undescribe(target);
            }
            window.removeEventListener("resize", handleWindowResize);
            window.removeEventListener("scroll", handleWindowScroll, true);
            document.removeEventListener("keydown", handleDocumentKeydown);
            document.removeEventListener("pointerup", release, true);
            document.removeEventListener("pointercancel", release, true);
            if (labelOnly)
                ownerDocument.removeEventListener("pointermove", handleLabelPointerMove, true);
            component.element.removeEventListener("mouseenter", handleTooltipMouseEnter);
            component.element.removeEventListener("mouseleave", handleTooltipMouseLeave);
            if (component.element.parentNode) {
                component.element.parentNode.removeChild(component.element);
            }
            lifecycle.destroy();
        },
    };
    const handleWindowResize = () => {
        api.updatePosition();
    };
    const handleWindowScroll = () => {
        api.updatePosition();
    };
    return api;
};
export default withAPI;
