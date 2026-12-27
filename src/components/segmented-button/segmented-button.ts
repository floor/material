// src/components/segmented-button/segmented-button.ts
import { pipe } from '../../core/compose/pipe';
import { createBase, withElement } from '../../core/compose/component';
import { addListener, emitListeners, removeListener, withEvents, type ListenerMap } from '../../core/compose/features/events';
import { withLifecycle } from '../../core/compose/features/lifecycle';
import { warnUnknownValue } from '../../core/utils/warn';
import { SegmentedButtonConfig, SegmentedButtonComponent, SegmentedButtonEvent, SelectionMode, Density, Segment } from './types';
import { createBaseConfig, getContainerConfig, toDensity, densityValue } from './config';
import { applySegmentSelectionRole, createSegment } from './segment';

/** Applies the optional selection roles without changing keyboard handling or focus. */
export function applySelectionSemantics(component: SegmentedButtonComponent, enabled: boolean): void {
  const multi = component.element.getAttribute("data-mode") === SelectionMode.MULTI;
  const role = enabled ? (multi ? "checkbox" : "radio") : undefined;
  component.element.setAttribute("role", role === "radio" ? "radiogroup" : "group");
  if (role === "radio") {
    // A caller can declare more than one selected segment. Keep the first
    // selected one when presenting the row as a radio group.
    for (const segment of component.getSelected().slice(1)) segment.setSelected(false);
  }
  for (const segment of component.segments) applySegmentSelectionRole(segment, role);
}

/**
 * Creates a new Segmented Button component
 *
 * A row of two to five segments for selecting options, switching views or
 * sorting, in single or multiple selection mode (Material 3 outlined
 * segmented button: 40dp high, 1dp outline, full outer corners).
 *
 * Migration to {@link createButtonGroup}:
 * - Use `kind: "connected"`, rename `segments` to `buttons` and `mode` to `selection`.
 * - For `selection: "single"`, set `required: true` and mark the first
 *   enabled button `selected: true` to keep the initial selection.
 * - Replace `getValue()` with `getSelected()` and read change events from `values`.
 * - Checkmarks are not automatic; supply `selectedIcon` as needed.
 *
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 *
 * @param {SegmentedButtonConfig} config - Segmented Button configuration
 * @returns {SegmentedButtonComponent} Segmented Button component instance
 *
 * @example
 * const view = createSegmentedButton({
 *   segments: [
 *     { text: 'Day', value: 'day', selected: true },
 *     { text: 'Week', value: 'week' },
 *     { text: 'Month', value: 'month' }
 *   ]
 * });
 * view.on('change', (event) => console.log(event.value[0]));
 *
 * @category Components
 */
const createSegmentedButton = (config: SegmentedButtonConfig = {}): SegmentedButtonComponent => {
  const baseConfig = createBaseConfig(config);
  const mode = baseConfig.mode === SelectionMode.MULTI ? SelectionMode.MULTI : SelectionMode.SINGLE;
  const prefix = baseConfig.prefix;
  let listeners: ListenerMap | undefined;
  let currentDensity = toDensity(baseConfig.density);

  try {
    const component = pipe(
      createBase,
      withEvents(),
      withElement(getContainerConfig(baseConfig)),
      withLifecycle()
    )(baseConfig);

    const applyDensity = (density: `${Density}`) => {
      const element = component.element;
      for (const level of [Density.COMFORTABLE, Density.COMPACT]) {
        element.classList.toggle(`${prefix}-segmented-button--density-${level}`, level === density);
      }
      element.setAttribute('data-density', density);
      // The shared density scale: the default sets nothing, so a group
      // follows a denser container around it.
      const steps = densityValue(density);
      if (steps === null) element.style.removeProperty(`--${prefix}-density`);
      else element.style.setProperty(`--${prefix}-density`, steps);
      currentDensity = density;
    };
    applyDensity(currentDensity);

    const segments: Segment[] = (baseConfig.segments || []).map(segmentConfig =>
      createSegment(segmentConfig, component.element, prefix, baseConfig.disabled, {
        ripple: baseConfig.ripple,
        rippleConfig: baseConfig.rippleConfig
      })
    );
    // Segments disabled in their own config stay disabled when the group is
    // enabled again. Keyed by segment instance so in-place value updates stay in sync.
    const ownDisabled = new Set<Segment>(
      segments.filter((_, index) => baseConfig.segments?.[index]?.disabled)
    );

    // Single selection always holds one segment: the first enabled one when
    // the config marks none.
    if (mode === SelectionMode.SINGLE && !segments.some(s => s.isSelected())) {
      segments.find(s => !s.isDisabled())?.setSelected(true);
    }

    const getSelected = () => segments.filter(segment => segment.isSelected());
    const getSelectedValues = () => getSelected().map(segment => segment.value);
    const findSegmentByValue = (value: string) => segments.find(segment => segment.value === value);

    /**
     * A click selects (single) or toggles (multi) the segment and emits
     * `change` when the selection moved. Selection methods are silent.
     */
    const handleSegmentClick = (event: Event) => {
      const clicked = segments.find(s => s.element === event.currentTarget);
      if (!clicked || clicked.isDisabled()) return;

      const oldValue = getSelectedValues();
      if (mode === SelectionMode.SINGLE) {
        segments.forEach(segment => segment.setSelected(segment === clicked));
      } else {
        clicked.setSelected(!clicked.isSelected());
      }

      const value = getSelectedValues();
      if (value.length !== oldValue.length || value.some(v => !oldValue.includes(v))) {
        const changeEvent: SegmentedButtonEvent = { selected: getSelected(), value, oldValue };
        if (listeners) emitListeners(listeners, 'change', changeEvent);
      }
    };

    // One tab stop, on the first enabled segment even when another is selected.
    // Left and Right move that stop and do not change the selection. They do
    // not wrap. ArrowRight moves toward the start when the row's CSS direction
    // is rtl; the dir attribute is not read.
    let stop = -1;
    const writeStops = (index: number) => {
      stop = index;
      for (const [at, segment] of segments.entries()) {
        segment.element.tabIndex = at === index ? 0 : -1;
      }
    };
    const keepStop = () => {
      if (stop >= 0 && !segments[stop]?.isDisabled()) {
        writeStops(stop);
        return;
      }
      writeStops(segments.findIndex(segment => !segment.isDisabled()));
    };
    const handleSegmentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const origin = segments.findIndex(segment => segment.element === event.currentTarget);
      const current = segments[origin];
      if (!current || current.isDisabled()) return;
      event.preventDefault();
      const view = component.element.ownerDocument.defaultView;
      const rtl = view?.getComputedStyle(component.element).direction === 'rtl';
      const step = (event.key === 'ArrowRight') !== rtl ? 1 : -1;
      let next = origin + step;
      while (segments[next]?.isDisabled()) next += step;
      if (!segments[next]) next = origin;
      writeStops(next);
      segments[next]!.element.focus({ preventScroll: true });
    };
    const handleSegmentFocus = (event: FocusEvent) => {
      const index = segments.findIndex(segment => segment.element === event.currentTarget);
      if (index < 0 || segments[index]!.isDisabled()) return;
      writeStops(index);
    };
    keepStop();

    segments.forEach(segment => {
      segment.element.addEventListener('click', handleSegmentClick);
      segment.element.addEventListener('keydown', handleSegmentKeyDown);
      segment.element.addEventListener('focusin', handleSegmentFocus);
    });

    const segmentedButton: SegmentedButtonComponent = {
      element: component.element,
      segments,

      getSelected,

      getValue() {
        return getSelectedValues();
      },

      select(value) {
        const segment = findSegmentByValue(value);

        // A value no segment carries clears the selection, as a native
        // <select> does for selectedIndex = -1, with a warning in development.
        if (!segment) {
          segments.forEach(s => s.setSelected(false));
          warnUnknownValue('segmented button', value);
          return this;
        }

        // `disabled` blocks the user, not the application: code can select a
        // disabled segment, as a form restoring saved data must.
        if (mode === SelectionMode.SINGLE) {
          segments.forEach(s => s.setSelected(s === segment));
        } else {
          segment.setSelected(true);
        }
        return this;
      },

      deselect(value) {
        const segment = findSegmentByValue(value);
        if (segment && !segment.isDisabled()) {
          // Single selection keeps its last selected segment.
          if (mode !== SelectionMode.SINGLE || getSelected().length > 1 || !segment.isSelected()) {
            segment.setSelected(false);
          }
        }
        return this;
      },

      enable() {
        component.element.classList.remove(`${prefix}-segmented-button--disabled`);
        segments.forEach(segment => {
          if (!ownDisabled.has(segment)) segment.setDisabled(false);
        });
        keepStop();
        return this;
      },

      disable() {
        component.element.classList.add(`${prefix}-segmented-button--disabled`);
        segments.forEach(segment => segment.setDisabled(true));
        keepStop();
        return this;
      },

      isDisabled() {
        return component.element.classList.contains(`${prefix}-segmented-button--disabled`);
      },

      enableSegment(value) {
        const segment = findSegmentByValue(value);
        if (segment) {
          segment.setDisabled(false);
          ownDisabled.delete(segment);
          keepStop();
        }
        return this;
      },

      disableSegment(value) {
        const segment = findSegmentByValue(value);
        if (segment) {
          segment.setDisabled(true);
          ownDisabled.add(segment);
          keepStop();
        }
        return this;
      },

      setDensity(density) {
        applyDensity(toDensity(density));
        return this;
      },

      getDensity() {
        return currentDensity;
      },

      on(event, handler) {
        addListener(listeners ??= new Map(), event, handler);
        return this;
      },

      off(event, handler) {
        if (listeners) removeListener(listeners, event, handler);
        return this;
      },

      destroy() {
        segments.forEach(segment => {
          segment.element.removeEventListener('click', handleSegmentClick);
          segment.element.removeEventListener('keydown', handleSegmentKeyDown);
          segment.element.removeEventListener('focusin', handleSegmentFocus);
          segment.destroy();
        });
        listeners?.clear();
        listeners = undefined;
        component.lifecycle.destroy();
      }
    };

    // The on map is the listeners registered at creation, ahead of any
    // listener the caller adds afterwards.
    if (baseConfig.on?.change) segmentedButton.on('change', baseConfig.on.change);

    if (baseConfig.selectionSemantics === true) applySelectionSemantics(segmentedButton, true);
    return segmentedButton;
  } catch (error) {
    console.error('Segmented Button creation error:', error);
    throw new Error(`Failed to create segmented button: ${(error as Error).message}`);
  }
};

export default createSegmentedButton;
