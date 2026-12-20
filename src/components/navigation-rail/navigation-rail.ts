import { PREFIX } from "../../core/config";
import { pipe } from '../../core/compose/pipe';
import { createBase, withElement } from '../../core/compose/component';
import { withLifecycle } from '../../core/compose/features/lifecycle';
import { createElementConfig } from '../../core/config/component';
import { createEmitter } from '../../core/state/emitter';
import { mountRailRipple } from '../../core/navigation/ripple';
import { createBaseConfig } from './config';
import { NAVIGATION_RAIL_DEFAULTS } from './constants';
import type { NavigationRailConfig, NavigationRailComponent, NavigationRailItemConfig } from './types';
import { setHTML } from "../../core/dom/html";
import { activeElementOf, createFocusTrap } from "../../core/dom/focus";
import { copyDestinations, createDestination, moveDestinationFocus, updateBadge as updateDestinationBadge, updateSelection as updateDestinations } from '../../core/navigation/destinations';
const copyItems = (items: NavigationRailItemConfig[]): NavigationRailItemConfig[] => copyDestinations(items, 'NavigationRail');
/**
 * Creates an M3 Expressive navigation rail with stable destinations during expansion.
 * Import its styles separately with `material/styles/navigation-rail`.
 * Links retain native browser navigation; onSelect can preventDefault for a router.
 */
export default function createNavigationRail(config: NavigationRailConfig = {}): NavigationRailComponent {
    const options = createBaseConfig(config);
    let items = copyItems(options.items || []);
    const component = pipe(createBase, withElement(createElementConfig(options, { tag: options.layout === 'modal' ? 'dialog' : 'nav', attributes: { 'aria-label': options.ariaLabel || 'Primary navigation' } })), withLifecycle())(options);
    const root: HTMLElement = component.element;
    const getClass: (name: string) => string = component.getClass;
    const cls = (part: string): string => getClass(`navigation-rail${part}`);
    const emitter = createEmitter();
    let expanded = !!options.expanded;
    let destroyed = false;
    // While the rail changes width the label and badge fade out and back in
    // (the swap keyframes); the class lives for the spring's duration.
    let switching: ReturnType<typeof setTimeout> | null = null;
    const SWITCH_DURATION = 450;
    const endSwitch = (): void => {
        if (switching !== null) clearTimeout(switching);
        switching = null;
        root.classList.remove(cls('--switching'));
    };
    const startSwitch = (): void => {
        endSwitch();
        root.classList.add(cls('--switching'));
        switching = setTimeout(endSwitch, SWITCH_DURATION);
    };
    let connectionObserver: MutationObserver | null = null;
    const dialog = options.layout === 'modal' ? root as HTMLDialogElement : null;
    const focusTrap = dialog ? createFocusTrap(dialog, { initialFocus: false }) : null;
    if (dialog)
        root.classList.add(cls('--modal'));
    if (options.hideWhenCollapsed)
        root.classList.add(cls('--hide-collapsed'));
    if (options.indicatorWidth === 'full-width')
        root.classList.add(cls('--full-width-indicator'));
    const nodes = new Map<string, HTMLElement>();
    const destinations = document.createElement('div');
    destinations.className = cls('__items');
    const header = document.createElement('div');
    header.className = cls('__header');
    let toggle: HTMLButtonElement | null = null;
    if (options.showToggle) {
        toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = cls('__toggle');
        header.append(toggle);
    }
    if (options.header)
        header.append(options.header);
    if (header.childElementCount)
        root.append(header);
    root.append(destinations);
    root.style.setProperty(`--${PREFIX}-navigation-rail-collapsed-width`, `${options.collapsedWidth}px`);
    root.style.setProperty(`--${PREFIX}-navigation-rail-collapsed-shift`, `${(NAVIGATION_RAIL_DEFAULTS.COLLAPSED_WIDTH - options.collapsedWidth!) / 2}px`);
    root.style.setProperty(`--${PREFIX}-navigation-rail-expanded-width`, `${options.expandedWidth}px`);
    const updateBadge = (item: NavigationRailItemConfig, element: HTMLElement): void => updateDestinationBadge(item, element, cls);
    const updateSelection = (): void => updateDestinations(items, nodes, cls);
    const render = (): void => {
        const focusedId = [...nodes].find(([, element]) => element === activeElementOf(destinations))?.[0];
        nodes.clear();
        destinations.replaceChildren();
        for (const item of items) {
            const element = createDestination(item, cls);
            nodes.set(item.id, element);
            destinations.append(element);
        }
        updateSelection();
        measure();
        if (focusedId) {
            const previous = nodes.get(focusedId);
            const target = previous && !previous.hasAttribute('aria-disabled') ? previous : [...nodes.values()].find(element => !element.hasAttribute('aria-disabled')) || toggle;
            target?.focus();
        }
    };
    // The expanded indicator hugs the icon and the label. Each
    // label is measured once in the expanded type scale on a hidden probe,
    // so the pill's size is known before an expand starts and animates with
    // it; measured again when items or fonts change.
    const hugs = options.indicatorWidth !== 'full-width';
    let measured = false;
    const measure = (): void => {
        if (!hugs || destroyed || !root.isConnected)
            return;
        const probe = document.createElement('span');
        probe.className = cls('__probe');
        probe.setAttribute('aria-hidden', 'true');
        root.append(probe);
        measured = true;
        // Layout pixels: undo a transform or zoom on the way to the screen.
        const scale = root.offsetWidth ? root.getBoundingClientRect().width / root.offsetWidth : 1;
        const name = `--${PREFIX}-navigation-rail-label-size`;
        // An item's first width replaces the full pill at once: a rail that
        // mounts expanded shows the hugged pill from its first frame instead
        // of shrinking into it (and a press on the label keeps its target).
        const settling: HTMLElement[] = [];
        for (const item of items) {
            const element = nodes.get(item.id);
            if (!element)
                continue;
            probe.textContent = item.label;
            // Rounded up: a label box a fraction short of its text ellipsizes.
            const label = Math.ceil(probe.getBoundingClientRect().width / (scale || 1) - 0.01);
            if (!label) {
                // Not laid out (hidden): keep the full pill until a later measure.
                measured = false;
                break;
            }
            if (!element.style.getPropertyValue(name)) {
                for (const part of element.querySelectorAll<HTMLElement>(`.${cls('__indicator')}, .${cls('__label')}`)) {
                    part.style.transition = 'none';
                    settling.push(part);
                }
            }
            element.style.setProperty(name, `${label}px`);
        }
        probe.remove();
        if (settling.length) {
            void root.offsetWidth;
            for (const part of settling)
                part.style.transition = '';
        }
    };
    const fonts = (root.ownerDocument as Document & { fonts?: EventTarget }).fonts;
    fonts?.addEventListener?.('loadingdone', measure);
    // The rail is usually created detached: measure once it is first laid out.
    const layout = hugs && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => { if (!measured) measure(); })
        : null;
    layout?.observe(root);
    const showModal = (): void => {
        if (!dialog || destroyed || !expanded)
            return;
        if (root.isConnected) {
            connectionObserver?.disconnect();
            connectionObserver = null;
            if (!dialog.open) {
                focusTrap?.capture();
                dialog.showModal();
            }
            focusTrap?.activate();
        }
        else if (!connectionObserver) {
            connectionObserver = new MutationObserver(showModal);
            connectionObserver.observe(root.ownerDocument, { childList: true, subtree: true });
            // The element mounts its dialog in a shadow root in this task.
            // The document observer cannot see that append.
            queueMicrotask(showModal);
        }
    };
    const synchronize = (): void => {
        if (expanded && !measured)
            measure();
        root.classList.toggle(cls('--expanded'), expanded);
        toggle?.setAttribute('aria-expanded', String(expanded));
        toggle?.setAttribute('aria-label', (expanded ? options.collapseLabel : options.expandLabel)!);
        if (toggle)
            setHTML(toggle, (expanded ? options.collapseIcon : options.expandIcon)!);
        if (dialog) {
            if (expanded)
                showModal();
            else {
                connectionObserver?.disconnect();
                connectionObserver = null;
                if (dialog.open)
                    dialog.close();
                focusTrap?.deactivate(true);
            }
        }
        else if (options.hideWhenCollapsed) {
            root.toggleAttribute('inert', !expanded);
            root.setAttribute('aria-hidden', String(!expanded));
        }
    };
    const setExpanded = (value: boolean): NavigationRailComponent => {
        if (destroyed || expanded === value)
            return api;
        expanded = value;
        startSwitch();
        synchronize();
        emitter.emit(value ? 'expand' : 'collapse', { expanded: value });
        return api;
    };
    const handleClick = (event: MouseEvent): void => {
        if (destroyed || event.defaultPrevented)
            return;
        const target = event.target as Element;
        if (dialog && target === root) {
            const rect = root.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)
                api.collapse();
            return;
        }
        if (toggle?.contains(target)) {
            api.toggle();
            return;
        }
        const element = target.closest<HTMLElement>(`.${cls('__item')}`);
        if (!element || !destinations.contains(element))
            return;
        const index = items.findIndex(item => nodes.get(item.id) === element), item = items[index];
        if (!item || item.disabled) {
            event.preventDefault();
            return;
        }
        if (item.href && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0))
            return;
        api.setActive(item.id);
        // `value`: the id, as the <m-navigation-rail> element's `change` carries it.
        const detail = { id: item.id, value: item.id, index, originalEvent: event };
        emitter.emit('select', detail);
    };
    const handleKeydown = (event: KeyboardEvent): void => {
        moveDestinationFocus(event, nodes, destinations, { next: 'ArrowDown', previous: 'ArrowUp' });
    };
    const dismiss = (event: Event): void => { event.preventDefault(); api.collapse(); };
    dialog?.addEventListener('cancel', dismiss);
    const closed = (): void => { if (!dialog?.open)
        api.collapse(); };
    dialog?.addEventListener('close', closed);
    root.addEventListener('click', handleClick);
    destinations.addEventListener('keydown', handleKeydown);
    const removeRipple = options.ripple ? mountRailRipple(root, cls) : undefined;
    const originalDestroy = component.lifecycle.destroy.bind(component.lifecycle);
    const destroy = (): void => {
        if (destroyed)
            return;
        destroyed = true;
        endSwitch();
        connectionObserver?.disconnect();
        connectionObserver = null;
        focusTrap?.destroy();
        layout?.disconnect();
        fonts?.removeEventListener?.('loadingdone', measure);
        dialog?.removeEventListener('cancel', dismiss);
        dialog?.removeEventListener('close', closed);
        if (dialog?.open)
            dialog.close();
        root.removeEventListener('click', handleClick);
        destinations.removeEventListener('keydown', handleKeydown);
        removeRipple?.();
        nodes.clear();
        emitter.clear();
        originalDestroy();
    };
    component.lifecycle.destroy = destroy;
    const api: NavigationRailComponent = {
        element: root, getClass, lifecycle: component.lifecycle, destroy,
        expand: () => setExpanded(true), collapse: () => setExpanded(false), toggle: () => setExpanded(!expanded), isExpanded: () => expanded,
        getValue: () => api.getActive(),
        getActive: () => items.find(item => item.active)?.id || null,
        setActive(id) {
            if (destroyed || (id !== null && !items.some(item => item.id === id && !item.disabled)))
                return api;
            items = items.map(item => ({ ...item, active: item.id === id }));
            updateSelection();
            return api;
        },
        getItems: () => items.map(item => ({ ...item })),
        setItems(value) { if (!destroyed) {
            const next = copyItems(value);
            items = next;
            render();
        } return api; },
        setBadge(id, badge, label) {
            if (destroyed)
                return api;
            const item = items.find(item => item.id === id);
            if (item) {
                item.badge = badge;
                item.badgeLabel = label;
                updateBadge(item, nodes.get(id)!);
            }
            return api;
        },
        on(event, handler) { if (!destroyed)
            emitter.on(event, handler); return api; },
        off(event, handler) { emitter.off(event, handler); return api; },
    };
    render();
    synchronize();
    // A config option is the listener registered at creation, ahead of any
    // listener the caller adds afterwards. A listener that destroys the rail
    // during emit no longer skips it: it has already run.
    if (options.onSelect) api.on('select', options.onSelect);
    if (options.onExpand) api.on('expand', options.onExpand);
    if (options.onCollapse) api.on('collapse', options.onCollapse);
    return api;
}
