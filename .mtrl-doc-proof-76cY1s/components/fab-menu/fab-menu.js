import { processClassNames } from "../../core/config/component.js";
import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { getCleanup } from "../../core/compose/cleanup.js";
import { PREFIX } from "../../core/config.js";
import { activeElementOf } from "../../core/dom/focus.js";
import { setHTML } from "../../core/dom/html.js";
import { getIcon } from "../../core/icons/registry.js";
import { warnDev } from "../../core/utils/warn.js";
import { composeButton } from "../button/compose.js";
import createFab from "../fab/index.js";
import { createPendingMenuKeys } from "../../core/dom/pending-keys.js";
import { fitVertically } from "../../core/dom/placement.js";
import { createConfig, CLOSE_ICON } from "./config.js";
import { staggerDelays } from "./stagger.js";
import { FAB_MENU_EVENTS, FAB_MENU_ITEMS, FAB_MENU_ITEM_EXIT, FAB_MENU_MENU_FROM, FAB_MENU_MENU_GAP, FAB_MENU_LIST_GAP, } from "./constants.js";
let ids = 0;
const WINDOW_MARGIN = 16;
const matches = (query) => typeof window.matchMedia === "function" && window.matchMedia(query).matches;
const createFabMenu = (config) => composeFabMenu(config);
export const composeFabMenu = (config, startup) => {
    const server = startup?.createMenu;
    const settings = createConfig(config);
    const { color, size, placement, items } = settings;
    const block = `${PREFIX}-fab-menu`;
    const id = `${block}-${++ids}`;
    if (items.length < FAB_MENU_ITEMS.MIN || items.length > FAB_MENU_ITEMS.MAX) {
        warnDev("FAB menu", `${items.length} items; the spec asks for ${FAB_MENU_ITEMS.MIN} to ${FAB_MENU_ITEMS.MAX} related actions`);
    }
    const component = pipe(createBase, withEvents(), withElement({
        tag: "div",
        componentName: "fab-menu",
        className: [
            `${block}--${color}`,
            `${block}--${size}`,
            placement !== "none" ? `${block}--${placement}` : "",
            processClassNames(settings.className || ""),
        ].filter(Boolean),
    }), withLifecycle())(settings);
    const resources = getCleanup(component);
    const root = component.element;
    const fab = createFab({
        icon: settings.icon,
        ariaLabel: settings.ariaLabel,
        size,
        variant: `${color}-container`,
        class: `${block}__fab`,
    });
    resources.add(() => fab.destroy());
    const button = fab.element;
    button.id = `${id}-fab`;
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", `${id}-list`);
    const closeIcon = document.createElement("span");
    closeIcon.className = `${block}__close`;
    closeIcon.setAttribute("aria-hidden", "true");
    setHTML(closeIcon, settings.closeIcon || getIcon("close", CLOSE_ICON));
    button.appendChild(closeIcon);
    root.appendChild(button);
    const list = document.createElement("div");
    list.className = `${block}__list`;
    list.id = `${id}-list`;
    list.setAttribute("role", "menu");
    list.setAttribute("aria-labelledby", button.id);
    list.setAttribute("inert", "");
    const entries = items.map((item) => {
        const itemButton = composeButton({
            variant: "text",
            size: "m",
            class: `${block}__item`,
        }, undefined, true);
        resources.add(() => itemButton.destroy());
        const element = itemButton.element;
        element.setAttribute("role", "menuitem");
        element.tabIndex = -1;
        const content = document.createElement("span");
        content.className = `${block}__item-content`;
        if (item.icon) {
            const icon = document.createElement("span");
            icon.className = `${block}__item-icon`;
            icon.setAttribute("aria-hidden", "true");
            setHTML(icon, item.icon);
            content.appendChild(icon);
        }
        const label = document.createElement("span");
        label.className = `${block}__item-text`;
        label.textContent = item.text;
        content.appendChild(label);
        element.appendChild(content);
        list.appendChild(element);
        return { item, element };
    });
    root.appendChild(list);
    const resolve = () => settings.presentation === "auto"
        ? (server ? window.innerWidth >= FAB_MENU_MENU_FROM : matches(`(min-width: ${FAB_MENU_MENU_FROM}px)`)) ? "menu" : "list"
        : settings.presentation;
    let presentation = resolve();
    const present = () => {
        root.classList.toggle(`${block}--list`, presentation === "list");
        root.classList.toggle(`${block}--menu`, presentation === "menu");
    };
    present();
    let menu = null;
    let opened = false;
    let destroyed = false;
    let startupOpen = startup?.open === true;
    let asked = [undefined, "keyboard"];
    const pendingKeys = createPendingMenuKeys(button, event => close(event));
    const setOpened = (next) => {
        if (next === opened)
            return;
        opened = next;
        if (!next) {
            startupOpen = false;
            pendingKeys.take();
        }
        button.setAttribute("aria-expanded", String(next));
        if (!settings.menu) {
            button.setAttribute("aria-controls", (next && presentation === "menu" && menu?.element.id) || list.id);
        }
        component.emit(next ? FAB_MENU_EVENTS.OPEN : FAB_MENU_EVENTS.CLOSE);
        if (!next) {
            const now = resolve();
            if (now !== presentation) {
                presentation = now;
                present();
            }
        }
    };
    let loading = null;
    const wire = (created) => {
        created.on("select", (event) => {
            if (event.itemId !== undefined)
                component.emit(FAB_MENU_EVENTS.SELECT, { id: event.itemId, value: event.itemId });
        });
        created.on("close", () => setOpened(false));
        if (created.element.id)
            button.setAttribute("aria-controls", created.element.id);
        resources.add(() => created.destroy());
        return created;
    };
    const composeMenu = (createMenu, visible) => wire(createMenu({
        opener: button,
        items: items.map(({ id, text, icon }) => ({ id, text, icon })),
        position: "top-end",
        offset: FAB_MENU_MENU_GAP,
        manualOpen: true,
        layer: "top",
        takePendingKeys: pendingKeys.take,
        ...(visible && { visible: true }),
    }));
    const loadMenu = () => {
        if (menu)
            return Promise.resolve(menu);
        if (settings.menu) {
            menu = wire(settings.menu(button, items));
            return Promise.resolve(menu);
        }
        loading ??= import("../menu/index.js").then(({ default: createMenu }) => {
            if (destroyed)
                return null;
            if (!menu) {
                menu = composeMenu(createMenu, opened && startupOpen);
                button.setAttribute("aria-expanded", String(opened));
                if (!opened)
                    button.setAttribute("aria-controls", list.id);
            }
            return menu;
        }, (error) => {
            loading = null;
            console.error("FAB menu: the menu failed to load:", error);
            return null;
        });
        return loading;
    };
    const preload = () => {
        if (!destroyed && resolve() === "menu")
            void loadMenu();
    };
    if (!server) {
        preload();
        button.addEventListener("pointerenter", preload, { once: true });
        button.addEventListener("focus", preload, { once: true });
    }
    const reduced = () => matches("(prefers-reduced-motion: reduce)");
    let opensDownward = false;
    const stagger = (opening, downward = false) => {
        const byDistance = reduced() ? entries.map(() => 0) : staggerDelays(entries.length, opening);
        const delays = downward ? [...byDistance].reverse() : byDistance;
        entries.forEach(({ element }, index) => element.style.setProperty(`--${PREFIX}-fab-menu-delay`, `${delays[index]}ms`));
        return Math.max(0, ...delays);
    };
    const onOutside = (event) => {
        if (!event.composedPath().includes(root))
            closeList(false);
    };
    const measure = () => entries.forEach(({ element }) => {
        const content = element.querySelector(`.${block}__item-content`);
        element.style.setProperty(`--${PREFIX}-fab-menu-item-width`, `${content.offsetWidth}px`);
    });
    const placeList = () => {
        const fab = root.getBoundingClientRect();
        if (fab.height === 0)
            return false;
        const above = fab.top - FAB_MENU_LIST_GAP - WINDOW_MARGIN;
        const below = window.innerHeight - fab.bottom - FAB_MENU_LIST_GAP - WINDOW_MARGIN;
        const fit = fitVertically({ preferred: "top", height: list.scrollHeight, above, below });
        const downward = fit.side === "bottom";
        root.classList.toggle(`${block}--list-down`, downward);
        placeHorizontally(fab);
        list.style.maxHeight = downward
            ? fit.maxHeight === null ? "" : `${fit.maxHeight}px`
            : above > 0 ? `${above}px` : "";
        return downward;
    };
    const placeHorizontally = (fab) => {
        const width = widest();
        const rtl = getComputedStyle(root).direction === "rtl";
        const endLeft = rtl ? fab.left : fab.right - width;
        const startLeft = rtl ? fab.right - width : fab.left;
        const inside = (left) => left >= 0 && left + width <= window.innerWidth;
        let start = false;
        let shift = 0;
        if (width > 0 && !inside(endLeft)) {
            if (inside(startLeft)) {
                start = true;
            }
            else {
                shift = endLeft < 0 ? -endLeft : window.innerWidth - (endLeft + width);
            }
        }
        root.classList.toggle(`${block}--list-start`, start);
        root.style.setProperty(`--${PREFIX}-fab-menu-shift`, `${shift}px`);
    };
    const widest = () => entries.reduce((widest, { element }) => {
        const content = element.querySelector(`.${block}__item-content`);
        return Math.max(widest, content?.offsetWidth ?? 0);
    }, 0);
    const openList = (initial = false) => {
        if (initial)
            root.classList.add(`${block}--open`);
        if (!server) {
            measure();
            opensDownward = placeList();
            if (!initial)
                stagger(true, opensDownward);
        }
        list.removeAttribute("inert");
        if (!initial)
            root.classList.add(`${block}--open`);
        document.addEventListener("pointerdown", onOutside, true);
        setOpened(true);
    };
    function closeList(restoreFocus) {
        if (!opened)
            return;
        const last = stagger(false, opensDownward);
        list.style.setProperty(`--${PREFIX}-fab-menu-exit`, `${last + FAB_MENU_ITEM_EXIT}ms`);
        const hadFocus = list.contains(activeElementOf(list));
        list.setAttribute("inert", "");
        root.classList.remove(`${block}--open`);
        document.removeEventListener("pointerdown", onOutside, true);
        if (restoreFocus || hadFocus)
            button.focus();
        setOpened(false);
    }
    resources.add(() => document.removeEventListener("pointerdown", onOutside, true));
    const focusItem = (index) => {
        const count = entries.length;
        if (count)
            entries[((index % count) + count) % count].element.focus();
    };
    const open = (event) => {
        if (opened || destroyed)
            return;
        if (presentation === "list") {
            openList(startupOpen);
            return;
        }
        asked = [event, event instanceof MouseEvent && event.detail > 0 ? "mouse" : "keyboard"];
        const loaded = loadMenu();
        if (!settings.menu && !startupOpen)
            pendingKeys.start();
        setOpened(true);
        void loaded.then((surface) => {
            if (!surface)
                setOpened(false);
            else if (opened && !destroyed && !surface.isOpen())
                surface.open(...asked);
        });
    };
    const close = (event) => {
        if (!opened)
            return;
        if (presentation === "list")
            closeList(false);
        else if (menu?.isOpen())
            menu.close(event, event === undefined);
        else
            setOpened(false);
    };
    const toggle = (event) => opened ? close() : open(event);
    button.addEventListener("click", (event) => {
        if (opened) {
            close();
            return;
        }
        if (presentation === "list" && event.detail > 0)
            button.focus({ preventScroll: true });
        open(event);
    });
    button.addEventListener("keydown", (event) => {
        if (!opened || presentation !== "list")
            return;
        if (event.key === "ArrowDown" || (event.key === "Tab" && !event.shiftKey))
            focusItem(0);
        else if (event.key === "ArrowUp")
            focusItem(entries.length - 1);
        else
            return;
        event.preventDefault();
    });
    list.addEventListener("keydown", (event) => {
        const from = entries.findIndex(({ element }) => element === event.target);
        if (event.key === "ArrowDown")
            focusItem(from + 1);
        else if (event.key === "ArrowUp")
            focusItem(from - 1);
        else if (event.key === "Home")
            focusItem(0);
        else if (event.key === "End")
            focusItem(entries.length - 1);
        else if (event.key === "Tab")
            closeList(true);
        else
            return;
        event.preventDefault();
    });
    root.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && opened && presentation === "list") {
            event.preventDefault();
            closeList(true);
        }
    });
    list.addEventListener("click", (event) => {
        const entry = entries.find(({ element }) => element.contains(event.target));
        if (!entry)
            return;
        component.emit(FAB_MENU_EVENTS.SELECT, { id: entry.item.id, value: entry.item.id });
        closeList(true);
    });
    if (settings.presentation === "auto") {
        const onResize = () => {
            if (opened)
                return;
            const now = resolve();
            if (now !== presentation) {
                presentation = now;
                present();
                preload();
            }
        };
        window.addEventListener("resize", onResize);
        resources.add(() => window.removeEventListener("resize", onResize));
    }
    resources.add(() => {
        destroyed = true;
        pendingKeys.take();
    });
    const fabMenu = {
        ...component,
        fab: button,
        list,
        addClass(...classes) {
            component.addClass(...classes);
            return this;
        },
        open(event) {
            open(event);
            return this;
        },
        close() {
            close();
            return this;
        },
        toggle(event) {
            toggle(event);
            return this;
        },
        isOpen() {
            return opened;
        },
        getPresentation() {
            return presentation;
        },
        on(event, handler) {
            component.on(event, handler);
            return this;
        },
        off(event, handler) {
            component.off(event, handler);
            return this;
        },
        destroy() {
            component.lifecycle.destroy();
        },
    };
    if (server && startupOpen) {
        if (presentation === "list")
            openList();
        else {
            menu = composeMenu(server, true);
            menu.element.classList.replace("menu--visible", `${PREFIX}-menu--visible`);
            root.append(menu.element);
            setOpened(true);
        }
    }
    return fabMenu;
};
export default createFabMenu;
export { createFabMenu };
