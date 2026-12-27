import { PREFIX } from "../../core/config";
import { pipe } from '../../core/compose/pipe';
import { createBase, withElement } from '../../core/compose/component';
import { addListener, emitListeners, removeListener, type ListenerMap } from '../../core/compose/features/events';
import { withLifecycle } from '../../core/compose/features/lifecycle';
import { createElementConfig } from '../../core/config/component';
import { mountRailRipple } from './ripple';
import { createBaseConfig } from './config';
import { NAVIGATION_RAIL_DEFAULTS } from './constants';
import type { NavigationRailConfig, NavigationRailComponent, NavigationRailItemConfig } from './types';
import { setHTML } from "../../core/dom/html";
import { activeElementOf, createFocusTrap } from "../../core/dom/focus";
import { copyDestinations, createDestination, moveDestinationFocus, updateBadge as updateDestinationBadge, updateSelection as updateDestinations } from '../../core/navigation/destinations';
const copyItems = (items: NavigationRailItemConfig[]): NavigationRailItemConfig[] => copyDestinations(items, 'NavigationRail');
// Label measures are batched: every pending rail appends its probes, all
// widths are read in one layout, then every pill is written. A page that
// creates many rails lays out once, not once per rail.
type LabelMeasure = { read: () => void; write: () => HTMLElement[] };
const runLabelMeasures = (starts: Iterable<() => LabelMeasure | null>): void => {
    const jobs: LabelMeasure[] = [];
    for (const start of starts) {
        const job = start();
        if (job)
            jobs.push(job);
    }
    for (const job of jobs)
        job.read();
    const settling = jobs.flatMap(job => job.write());
    if (!settling.length)
        return;
    // A style flush (not a layout) applies each first width with no transition.
    void getComputedStyle(settling[0]).transitionDuration;
    for (const part of settling)
        part.style.transition = '';
};
const pendingLabelMeasures = new Set<() => LabelMeasure | null>();
let labelMeasureFrame = 0;
const scheduleLabelMeasure = (start: () => LabelMeasure | null): void => {
    // No frames (a server render): nothing is laid out, so nothing to measure.
    if (typeof requestAnimationFrame !== 'function')
        return;
    pendingLabelMeasures.add(start);
    if (labelMeasureFrame)
        return;
    labelMeasureFrame = requestAnimationFrame(() => {
        labelMeasureFrame = 0;
        const starts = [...pendingLabelMeasures];
        pendingLabelMeasures.clear();
        runLabelMeasures(starts);
    });
};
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
    let listeners: ListenerMap | undefined;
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
    let removeTogglePress: (() => void) | undefined;
    if (options.showToggle) {
        toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = cls('__toggle');
        const pressToggleKey = (event: KeyboardEvent): void => {
            if (!event.repeat && (event.key === ' ' || event.key === 'Enter'))
                toggle!.setAttribute('data-pressed', '');
        };
        const releaseToggleKey = (): void => { toggle!.removeAttribute('data-pressed'); };
        toggle.addEventListener('keydown', pressToggleKey);
        toggle.addEventListener('keyup', releaseToggleKey);
        toggle.addEventListener('blur', releaseToggleKey);
        removeTogglePress = () => {
            toggle!.removeEventListener('keydown', pressToggleKey);
            toggle!.removeEventListener('keyup', releaseToggleKey);
            toggle!.removeEventListener('blur', releaseToggleKey);
            toggle!.removeAttribute('data-pressed');
        };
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
        // New items in an expanded rail are measured at once, so their pills
        // hug from this frame; a rail being created waits for the batch.
        if (expanded && constructed)
            measureNow();
        else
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
    let constructed = false;
    const startMeasure = (): LabelMeasure | null => {
        if (!hugs || destroyed || !root.isConnected)
            return null;
        const probes: [HTMLElement, HTMLElement][] = [];
        for (const item of items) {
            const element = nodes.get(item.id);
            if (!element)
                continue;
            const probe = document.createElement('span');
            probe.className = cls('__probe');
            probe.setAttribute('aria-hidden', 'true');
            probe.textContent = item.label;
            root.append(probe);
            probes.push([element, probe]);
        }
        const widths: number[] = [];
        return {
            read: () => {
                // Layout pixels: undo a transform or zoom on the way to the screen.
                const scale = root.offsetWidth ? root.getBoundingClientRect().width / root.offsetWidth : 1;
                // Rounded up: a label box a fraction short of its text ellipsizes.
                for (const [, probe] of probes)
                    widths.push(Math.ceil(probe.getBoundingClientRect().width / (scale || 1) - 0.01));
            },
            write: () => {
                const name = `--${PREFIX}-navigation-rail-label-size`;
                // An item's first width replaces the full pill at once: a rail that
                // mounts expanded shows the hugged pill from its first frame instead
                // of shrinking into it (and a press on the label keeps its target).
                const settling: HTMLElement[] = [];
                measured = true;
                probes.forEach(([element, probe], index) => {
                    probe.remove();
                    const label = widths[index];
                    if (!measured)
                        return;
                    if (!label) {
                        // Not laid out (hidden): keep the full pill until a later measure.
                        measured = false;
                        return;
                    }
                    if (!element.style.getPropertyValue(name)) {
                        for (const part of element.querySelectorAll<HTMLElement>(`.${cls('__indicator')}, .${cls('__label')}`)) {
                            part.style.transition = 'none';
                            settling.push(part);
                        }
                    }
                    element.style.setProperty(name, `${label}px`);
                });
                return settling;
            },
        };
    };
    const measure = (): void => scheduleLabelMeasure(startMeasure);
    // Measures this rail at once, taking it out of the frame's batch; a rail
    // that is not connected keeps its queued measure.
    const measureNow = (): void => {
        if (!hugs || destroyed || !root.isConnected)
            return;
        pendingLabelMeasures.delete(startMeasure);
        runLabelMeasures([startMeasure]);
    };
    const fonts = (root.ownerDocument as Document & { fonts?: EventTarget }).fonts;
    fonts?.addEventListener?.('loadingdone', measure);
    // The rail is usually created detached: the first frame measures it, and a
    // rail that was hidden then is measured once it is laid out.
    const layout = hugs && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => { if (!measured && !pendingLabelMeasures.has(startMeasure)) measureNow(); })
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
    const setToggleIcon = (button: HTMLButtonElement, markup: string): void => {
        const rippleClass = cls('__ripple');
        const scratch = button.ownerDocument.createElement('div');
        setHTML(scratch, markup);
        const firstWave = [...button.children].find(child => child.classList.contains(rippleClass)) ?? null;
        for (let node = button.firstChild; node;) {
            const next = node.nextSibling;
            if (!(node instanceof Element && node.classList.contains(rippleClass)))
                node.remove();
            node = next;
        }
        while (scratch.firstChild)
            button.insertBefore(scratch.firstChild, firstWave);
    };
    const synchronize = (): void => {
        // An expand needs the pill's size before it animates; a rail created
        // expanded is measured with the others in its first frame.
        if (expanded && !measured && !pendingLabelMeasures.has(startMeasure))
            measureNow();
        root.classList.toggle(cls('--expanded'), expanded);
        toggle?.setAttribute('aria-expanded', String(expanded));
        toggle?.setAttribute('aria-label', (expanded ? options.collapseLabel : options.expandLabel)!);
        if (toggle)
            setToggleIcon(toggle, (expanded ? options.collapseIcon : options.expandIcon)!);
        if (dialog) {
            if (expanded)
                showModal();
            else {
                connectionObserver?.disconnect();
                connectionObserver = null;
                toggle?.removeAttribute('data-pressed');
                toggle?.querySelectorAll(`.${cls('__ripple')}`).forEach(wave => wave.remove());
                if (dialog.open)
                    dialog.close();
                focusTrap?.deactivate(true);
            }
        }
        else if (options.hideWhenCollapsed) {
            if (!expanded) {
                toggle?.removeAttribute('data-pressed');
                toggle?.querySelectorAll(`.${cls('__ripple')}`).forEach(wave => wave.remove());
            }
            root.toggleAttribute('inert', !expanded);
            root.setAttribute('aria-hidden', String(!expanded));
        }
    };
    const setExpanded = (value: boolean): NavigationRailComponent => {
        if (destroyed || expanded === value)
            return api;
        // An expand animates to the pill's size: a measure still waiting
        // for the frame (a new rail, or new items) runs now.
        if (value && (!measured || pendingLabelMeasures.has(startMeasure)))
            measureNow();
        expanded = value;
        startSwitch();
        synchronize();
        if (listeners) emitListeners(listeners, value ? 'expand' : 'collapse', { expanded: value });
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
        if (listeners) emitListeners(listeners, 'select', detail);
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
        pendingLabelMeasures.delete(startMeasure);
        fonts?.removeEventListener?.('loadingdone', measure);
        dialog?.removeEventListener('cancel', dismiss);
        dialog?.removeEventListener('close', closed);
        if (dialog?.open)
            dialog.close();
        root.removeEventListener('click', handleClick);
        destinations.removeEventListener('keydown', handleKeydown);
        removeTogglePress?.();
        removeRipple?.();
        nodes.clear();
        listeners?.clear();
        listeners = undefined;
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
        on(event, handler) {
            if (!destroyed) addListener(listeners ??= new Map(), event, handler);
            return api;
        },
        off(event, handler) {
            if (listeners) removeListener(listeners, event, handler);
            return api;
        },
    };
    render();
    synchronize();
    constructed = true;
    // A config option is the listener registered at creation, ahead of any
    // listener the caller adds afterwards. A listener that destroys the rail
    // during emit no longer skips it: it has already run.
    if (options.onSelect) api.on('select', options.onSelect);
    if (options.onExpand) api.on('expand', options.onExpand);
    if (options.onCollapse) api.on('collapse', options.onCollapse);
    return api;
}
