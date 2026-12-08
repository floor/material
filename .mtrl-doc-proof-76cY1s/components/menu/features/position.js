import { fitVertically } from "../../../core/dom/placement.js";
import { effectiveZoom } from "../../../core/dom/zoom.js";
export const createPositioner = (component, config) => {
    const VIEWPORT_MARGIN = 48;
    const MIN_MENU_HEIGHT = 100;
    const positionElement = (menuElement, openerElement, preferredPosition, isSubmenu = false) => {
        if (!menuElement || !openerElement)
            return;
        menuElement.classList.toggle(component.getClass("menu--rtl"), getComputedStyle(menuElement).direction === "rtl");
        const topLayer = config.layer === "top";
        const position = topLayer ? "fixed" : "absolute";
        const hasContainer = !topLayer && config.container && config.container !== document.body;
        menuElement.style.position = position;
        const scrollX = hasContainer || topLayer
            ? 0
            : window.pageXOffset || document.documentElement.scrollLeft;
        const scrollY = hasContainer || topLayer
            ? 0
            : window.pageYOffset || document.documentElement.scrollTop;
        const openerRect = openerElement.getBoundingClientRect();
        const zoom = effectiveZoom(openerElement);
        const parentMenu = isSubmenu
            ? openerElement.closest(`.${component.getClass("menu")}`)
            : null;
        const rawParentMenuRect = parentMenu ? parentMenu.getBoundingClientRect() : null;
        const horizontalRect = rawParentMenuRect && rawParentMenuRect.width >= openerRect.width
            ? rawParentMenuRect
            : openerRect;
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        const contextElement = menuElement.offsetParent;
        const inDocumentSpace = !contextElement || contextElement === document.body || contextElement === document.documentElement;
        const contextRect = inDocumentSpace ? null : contextElement.getBoundingClientRect();
        const contextZoom = contextRect ? effectiveZoom(contextElement) : zoom;
        let portTop = 0;
        let portLeft = 0;
        let containerZoom = zoom;
        let limitTop = 0;
        let limitBottom = viewportHeight;
        let containerClips = false;
        if (hasContainer && config.container) {
            const overflow = getComputedStyle(config.container);
            containerClips = [overflow.overflow, overflow.overflowX, overflow.overflowY]
                .some((value) => value !== "visible");
            const port = config.container.getBoundingClientRect();
            containerZoom = effectiveZoom(config.container);
            portTop = port.top + config.container.clientTop * containerZoom;
            portLeft = port.left + config.container.clientLeft * containerZoom;
            if (containerClips) {
                const portBottom = portTop + config.container.clientHeight * containerZoom;
                limitTop = Math.max(limitTop, portTop);
                limitBottom = Math.min(limitBottom, portBottom);
            }
        }
        const tempMenu = menuElement.cloneNode(true);
        tempMenu.style.visibility = "hidden";
        tempMenu.style.display = "block";
        tempMenu.style.position = position;
        tempMenu.style.top = "0";
        tempMenu.style.left = "0";
        tempMenu.style.transform = "none";
        tempMenu.style.opacity = "0";
        tempMenu.style.pointerEvents = "none";
        tempMenu.style.maxHeight = config.maxHeight ?? "";
        tempMenu.classList.add(`${component.getClass("menu--visible")}`);
        if (config.width === "100%" && !isSubmenu) {
            tempMenu.style.width = `${openerRect.width / (hasContainer ? containerZoom : contextRect ? contextZoom : zoom)}px`;
        }
        const parentHost = menuElement.parentElement && menuElement.parentElement !== document.body
            ? menuElement.parentElement
            : null;
        const measureContainer = (topLayer && menuElement.parentNode) || config.container || parentHost || document.body;
        measureContainer.appendChild(tempMenu);
        const menuRect = tempMenu.getBoundingClientRect();
        measureContainer.removeChild(tempMenu);
        const offset = config.offset !== undefined ? config.offset : 8;
        let top = 0;
        let left = 0;
        let calculatedPosition = preferredPosition;
        if (isSubmenu) {
            calculatedPosition = preferredPosition || "right-start";
            if (config.autoFlip !== false &&
                calculatedPosition.startsWith("right") &&
                horizontalRect.right + menuRect.width + offset > viewportWidth - 16) {
                calculatedPosition = calculatedPosition.replace("right", "left");
            }
            else if (config.autoFlip !== false &&
                calculatedPosition.startsWith("left") &&
                horizontalRect.left - menuRect.width - offset < 16) {
                calculatedPosition = calculatedPosition.replace("left", "right");
            }
            if (config.autoFlip !== false && openerRect.top + menuRect.height > viewportHeight - 48) {
                if (calculatedPosition === "right-start") {
                    calculatedPosition = "right-end";
                }
                else if (calculatedPosition === "left-start") {
                    calculatedPosition = "left-end";
                }
            }
        }
        else {
            switch (preferredPosition) {
                case "right-start":
                case "right":
                case "left-start":
                case "left":
                    if (openerRect.bottom + menuRect.height > viewportHeight - 48) {
                        if (preferredPosition === "right-start") {
                            calculatedPosition = "right-end";
                        }
                        else if (preferredPosition === "left-start") {
                            calculatedPosition = "left-end";
                        }
                        else if (preferredPosition === "right") {
                            top =
                                openerRect.top - (menuRect.height - openerRect.height) - offset;
                        }
                        else if (preferredPosition === "left") {
                            top =
                                openerRect.top - (menuRect.height - openerRect.height) - offset;
                        }
                    }
                    break;
            }
        }
        let height = menuRect.height;
        let fitted = null;
        const placeZoom = hasContainer ? containerZoom : zoom;
        const placeOffset = hasContainer ? offset * placeZoom : offset;
        const placeMargin = hasContainer ? VIEWPORT_MARGIN * placeZoom : VIEWPORT_MARGIN;
        if (!isSubmenu && /^(top|bottom)/.test(calculatedPosition)) {
            const below = limitBottom - openerRect.bottom - placeOffset - placeMargin;
            const above = openerRect.top - limitTop - placeOffset - placeMargin;
            const fit = fitVertically({
                preferred: calculatedPosition.startsWith("top") ? "top" : "bottom",
                height,
                above,
                below,
                minHeight: MIN_MENU_HEIGHT,
                autoFlip: config.autoFlip !== false,
            });
            calculatedPosition = calculatedPosition.replace(/^(top|bottom)/, fit.side);
            if (fit.maxHeight !== null) {
                fitted = fit.maxHeight;
                height = fit.maxHeight;
            }
        }
        const capLocal = fitted !== null && hasContainer ? fitted / containerZoom : fitted;
        menuElement.style.maxHeight = capLocal !== null ? `${capLocal}px` : (config.maxHeight ?? "");
        if (!isSubmenu &&
            menuRect.width > openerRect.width &&
            (calculatedPosition === "top-start" || calculatedPosition === "bottom-start") &&
            getComputedStyle(openerElement).direction === "rtl")
            calculatedPosition = calculatedPosition.replace("start", "end");
        const positionClasses = [
            "position-top",
            "position-bottom",
            "position-right",
            "position-left",
        ];
        positionClasses.forEach((posClass) => {
            menuElement.classList.remove(`${component.getClass("menu")}--${posClass}`);
        });
        const menuAppearsAboveOpener = calculatedPosition.startsWith("top") ||
            calculatedPosition === "right-end" ||
            calculatedPosition === "left-end" ||
            (calculatedPosition === "right" && top < openerRect.top) ||
            (calculatedPosition === "left" && top < openerRect.top);
        if (menuAppearsAboveOpener) {
            menuElement.classList.add(`${component.getClass("menu")}--position-top`);
        }
        else if (calculatedPosition.startsWith("left")) {
            menuElement.classList.add(`${component.getClass("menu")}--position-left`);
        }
        else if (calculatedPosition.startsWith("right")) {
            menuElement.classList.add(`${component.getClass("menu")}--position-right`);
        }
        else {
            menuElement.classList.add(`${component.getClass("menu")}--position-bottom`);
        }
        const contextPortTop = contextRect ? contextRect.top + contextElement.clientTop * contextZoom : 0;
        const contextPortLeft = contextRect ? contextRect.left + contextElement.clientLeft * contextZoom : 0;
        const contextLocalTop = (viewport) => contextRect ? (viewport - contextPortTop) / contextZoom + contextElement.scrollTop : viewport + scrollY;
        const contextLocalLeft = (viewport) => contextRect ? (viewport - contextPortLeft) / contextZoom + contextElement.scrollLeft : viewport + scrollX;
        const toViewportTop = (value) => (contextRect ? value : value - scrollY);
        const fromViewportTop = (value) => (contextRect ? value : value + scrollY);
        const toViewportLeft = (value) => (contextRect ? value : value - scrollX);
        const fromViewportLeft = (value) => (contextRect ? value : value + scrollX);
        const offsetX = hasContainer || contextRect ? 0 : scrollX;
        const offsetY = hasContainer || contextRect ? 0 : scrollY;
        switch (calculatedPosition) {
            case "top-start":
                top = openerRect.top + offsetY - height - placeOffset;
                left = openerRect.left + offsetX;
                break;
            case "top":
                top = openerRect.top + offsetY - height - placeOffset;
                left =
                    openerRect.left + offsetX + openerRect.width / 2 - menuRect.width / 2;
                break;
            case "top-end":
                top = openerRect.top + offsetY - height - placeOffset;
                left = openerRect.right + offsetX - menuRect.width;
                break;
            case "right-start":
                top = openerRect.top + offsetY;
                left = horizontalRect.right + offsetX + placeOffset;
                break;
            case "right":
                if (top === 0) {
                    top =
                        openerRect.top +
                            offsetY +
                            openerRect.height / 2 -
                            height / 2;
                }
                else {
                    top += offsetY;
                }
                left = horizontalRect.right + offsetX + placeOffset;
                break;
            case "right-end":
                top = openerRect.bottom + offsetY - height;
                left = horizontalRect.right + offsetX + placeOffset;
                break;
            case "bottom-start":
                top = openerRect.bottom + offsetY + placeOffset;
                left = openerRect.left + offsetX;
                break;
            case "bottom":
                top = openerRect.bottom + offsetY + placeOffset;
                left =
                    openerRect.left + offsetX + openerRect.width / 2 - menuRect.width / 2;
                break;
            case "bottom-end":
                top = openerRect.bottom + offsetY + placeOffset;
                left = openerRect.right + offsetX - menuRect.width;
                break;
            case "left-start":
                top = openerRect.top + offsetY;
                left = horizontalRect.left + offsetX - menuRect.width - placeOffset;
                break;
            case "left":
                if (top === 0) {
                    top =
                        openerRect.top +
                            offsetY +
                            openerRect.height / 2 -
                            height / 2;
                }
                else {
                    top += offsetY;
                }
                left = horizontalRect.left + offsetX - menuRect.width - placeOffset;
                break;
            case "left-end":
                top = openerRect.bottom + offsetY - height;
                left = horizontalRect.left + offsetX - menuRect.width - placeOffset;
                break;
        }
        if (hasContainer) {
            const toLocalY = (value) => (value - portTop) / containerZoom + (config.container?.scrollTop ?? 0);
            const toLocalX = (value) => (value - portLeft) / containerZoom + (config.container?.scrollLeft ?? 0);
            menuElement.style.top = `${toLocalY(top)}px`;
            menuElement.style.left = `${toLocalX(left)}px`;
            if (config.width === "100%" && !isSubmenu) {
                menuElement.style.width = `${openerRect.width / containerZoom}px`;
            }
            return;
        }
        const minTopSpacing = 48;
        if (toViewportTop(top) < minTopSpacing) {
            top = fromViewportTop(minTopSpacing);
        }
        const bottomEdge = toViewportTop(top) + height;
        if (fitted === null && bottomEdge > viewportHeight - VIEWPORT_MARGIN) {
            const available = viewportHeight - toViewportTop(top) - VIEWPORT_MARGIN;
            const shrunk = Math.max(available, Math.min(height, MIN_MENU_HEIGHT));
            const configured = config.maxHeight ? parseInt(config.maxHeight, 10) : NaN;
            menuElement.style.maxHeight = `${Number.isNaN(configured) ? shrunk : Math.min(shrunk, configured)}px`;
        }
        if (config.width === "100%" && !isSubmenu) {
            menuElement.style.width = `${openerRect.width / (contextRect ? contextZoom : zoom)}px`;
        }
        const finalTop = Math.max(fromViewportTop(minTopSpacing), top);
        const finalLeft = Math.max(fromViewportLeft(16), left);
        menuElement.style.top = contextRect ? `${contextLocalTop(finalTop)}px` : `${finalTop / zoom}px`;
        menuElement.style.left = contextRect ? `${contextLocalLeft(finalLeft)}px` : `${finalLeft / zoom}px`;
        if (toViewportLeft(finalLeft) + menuRect.width > viewportWidth - 16) {
            menuElement.style.left = "auto";
            menuElement.style.right = "16px";
        }
    };
    const positionMenu = (openerElement) => {
        if (!openerElement || !component.element)
            return;
        positionElement(component.element, config.positionTarget ?? openerElement, config.position ?? "bottom-start", false);
    };
    const positionSubmenu = (submenuElement, parentItemElement, level = 1) => {
        if (!submenuElement || !parentItemElement)
            return;
        const prefPosition = level % 2 === 1 ? "right-start" : "left-start";
        submenuElement.style.zIndex = `${1000 + level * 10}`;
        positionElement(submenuElement, parentItemElement, prefPosition, true);
    };
    return {
        positionMenu,
        positionSubmenu,
        positionElement,
    };
};
const withPosition = (config) => (component) => {
    if (!component.element) {
        return component;
    }
    const positioner = createPositioner(component, config);
    return {
        ...component,
        position: positioner,
    };
};
export default withPosition;
