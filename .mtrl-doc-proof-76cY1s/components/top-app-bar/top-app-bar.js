import { processClassNames } from "../../core/config/component.js";
import { isServerDocument } from "../../core/dom/server-document.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { createConfig, isFlexibleAppBar } from "./config.js";
import { TOP_APP_BAR_DEFAULTS, TOP_APP_BAR_TYPES } from "./constants.js";
export const createTopAppBar = (config = {}) => {
    const componentConfig = createConfig(config);
    if (componentConfig.scrollable && typeof componentConfig.scrollTarget === "string") {
        document.querySelector(componentConfig.scrollTarget);
    }
    const component = createBase(componentConfig);
    const createContainers = () => {
        const leadingContainer = document.createElement("div");
        leadingContainer.className = `${component.getClass("top-app-bar")}__leading`;
        const headlineElement = document.createElement("h1");
        headlineElement.className = `${component.getClass("top-app-bar")}__headline`;
        if (componentConfig.title) {
            headlineElement.textContent = componentConfig.title;
        }
        const trailingContainer = document.createElement("div");
        trailingContainer.className = `${component.getClass("top-app-bar")}__trailing`;
        return { leadingContainer, headlineElement, trailingContainer };
    };
    const { leadingContainer, headlineElement, trailingContainer } = createContainers();
    const barClass = component.getClass("top-app-bar");
    const usesBaselineRows = (type) => type === "medium" || type === "large";
    const canCompress = (type) => !!componentConfig.compressible && (usesBaselineRows(type) || isFlexibleAppBar(type));
    let content;
    let subtitleElement;
    const updateSubtitle = () => {
        if (!subtitleElement)
            return;
        const text = componentConfig.subtitle ?? "";
        subtitleElement.textContent = text;
        subtitleElement.toggleAttribute("hidden", !text.trim());
    };
    const flexibleContent = () => {
        if (!content) {
            content = document.createElement("div");
            content.className = `${barClass}__content`;
            if (componentConfig.image) {
                const image = document.createElement("div");
                image.className = `${barClass}__image`;
                image.append(componentConfig.image);
                content.append(image);
            }
            subtitleElement = document.createElement("div");
            subtitleElement.className = `${barClass}__subtitle`;
            subtitleElement.setAttribute("part", "subtitle");
            content.append(subtitleElement);
            updateSubtitle();
        }
        content.insertBefore(headlineElement, subtitleElement);
        return content;
    };
    const getInitialClasses = () => {
        const classes = [processClassNames(componentConfig.className || "")];
        if (componentConfig.type !== "small") {
            classes.push(`${component.getClass("top-app-bar")}--${componentConfig.type}`);
        }
        if (canCompress(componentConfig.type))
            classes.push(`${barClass}--compressible`);
        return classes.filter((name) => Boolean(name));
    };
    const enhancedComponent = withElement({
        tag: componentConfig.tag,
        componentName: "top-app-bar",
        className: getInitialClasses(),
        attributes: {
            role: "banner",
            "aria-label": "Top app bar",
            ...(componentConfig.insetLayout ? { "data-inset-layout": componentConfig.insetLayout } : {}),
        },
        interactive: true,
    })(component);
    const withEventsComponent = withEvents()(enhancedComponent);
    const withLifecycleComponent = withLifecycle()(withEventsComponent);
    const barElement = withLifecycleComponent.element;
    const syncTitleAlign = () => {
        barElement.toggleAttribute("data-title-center", isFlexibleAppBar(componentConfig.type) && componentConfig.titleAlign === "center");
    };
    const setupDomStructure = () => {
        if (isFlexibleAppBar(componentConfig.type)) {
            barElement.append(leadingContainer, flexibleContent(), trailingContainer);
        }
        else if (usesBaselineRows(componentConfig.type)) {
            const topRow = document.createElement("div");
            const bottomRow = document.createElement("div");
            topRow.className = bottomRow.className = `${barClass}__row`;
            topRow.append(leadingContainer, trailingContainer);
            bottomRow.append(headlineElement);
            barElement.append(topRow, bottomRow);
        }
        else {
            barElement.append(leadingContainer, headlineElement, trailingContainer);
        }
        syncTitleAlign();
    };
    setupDomStructure();
    let isScrolled = false;
    let scrollStateChosen = false;
    const applyScroll = (position) => {
        const shouldBeScrolled = position > (componentConfig.scrollThreshold ?? TOP_APP_BAR_DEFAULTS.SCROLL_THRESHOLD) ||
            (position > 0 && isScrolled && isFlexibleAppBar(componentConfig.type) && canCompress(componentConfig.type));
        if (isScrolled === shouldBeScrolled)
            return;
        isScrolled = shouldBeScrolled;
        withLifecycleComponent.element.classList.toggle(`${component.getClass("top-app-bar")}--scrolled`, isScrolled);
        componentConfig.onScroll?.(isScrolled);
    };
    if (componentConfig.scrollable) {
        const target = componentConfig.scrollTarget;
        const owner = withLifecycleComponent.element.ownerDocument;
        const selected = typeof target === "string";
        const listened = target == null ? window : selected ? owner : target;
        const read = () => target == null
            ? window.scrollY
            : typeof target === "string"
                ? owner.querySelector(target)?.scrollTop
                : target.scrollTop;
        const onTargetScroll = (event) => {
            if (typeof target === "string" && event.composedPath()[0] !== owner.querySelector(target))
                return;
            const position = read();
            if (position !== undefined)
                applyScroll(position);
        };
        const view = owner.defaultView;
        let listening = false;
        let stopped = false;
        const arm = () => {
            if (stopped)
                return;
            if (!scrollStateChosen) {
                const first = read();
                if (first !== undefined)
                    applyScroll(first);
            }
            if (stopped)
                return;
            listened.addEventListener("scroll", onTargetScroll, { capture: selected, passive: true });
            listening = true;
        };
        const schedule = !isServerDocument(owner) && view
            && typeof view.requestAnimationFrame === "function"
            && typeof view.cancelAnimationFrame === "function"
            ? view
            : null;
        const frame = schedule ? schedule.requestAnimationFrame(arm) : (arm(), 0);
        const originalDestroy = withLifecycleComponent.lifecycle.destroy;
        withLifecycleComponent.lifecycle.destroy = () => {
            stopped = true;
            schedule?.cancelAnimationFrame(frame);
            if (listening)
                listened.removeEventListener("scroll", onTargetScroll, { capture: selected });
            originalDestroy();
        };
    }
    const topAppBar = {
        ...withLifecycleComponent,
        addClass(...classes) {
            withLifecycleComponent.addClass(...classes);
            return this;
        },
        destroy() {
            withLifecycleComponent.lifecycle.destroy();
        },
        setTitle(title) {
            headlineElement.textContent = title;
            return this;
        },
        setSubtitle(subtitle) {
            componentConfig.subtitle = subtitle;
            updateSubtitle();
            return this;
        },
        setTitleAlign(alignment) {
            componentConfig.titleAlign = alignment;
            syncTitleAlign();
            return this;
        },
        getTitle() {
            return headlineElement.textContent || "";
        },
        addLeadingElement(element) {
            leadingContainer.appendChild(element);
            return this;
        },
        addTrailingElement(element) {
            trailingContainer.appendChild(element);
            return this;
        },
        setType(type) {
            componentConfig.type = type;
            barElement.classList.remove(...Object.values(TOP_APP_BAR_TYPES).map(value => `${barClass}--${value}`));
            if (type !== "small")
                barElement.classList.add(`${barClass}--${type}`);
            barElement.classList.toggle(`${barClass}--compressible`, canCompress(type));
            barElement.replaceChildren();
            setupDomStructure();
            return this;
        },
        setScrollState(scrolled) {
            scrollStateChosen = true;
            isScrolled = scrolled;
            if (scrolled) {
                this.element.classList.add(`${component.getClass("top-app-bar")}--scrolled`);
            }
            else {
                this.element.classList.remove(`${component.getClass("top-app-bar")}--scrolled`);
            }
            return this;
        },
        getHeadlineElement() {
            return headlineElement;
        },
        getLeadingContainer() {
            return leadingContainer;
        },
        getTrailingContainer() {
            return trailingContainer;
        },
    };
    return topAppBar;
};
export const createAppBar = createTopAppBar;
