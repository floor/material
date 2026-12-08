// src/components/button-group/button-group.ts

import { pipe } from '../../core/compose/pipe';
import { warnUnknownValue } from '../../core/utils/warn';
import { createBase, withElement } from '../../core/compose/component';
import { withEvents } from '../../core/compose/features/events';
import { withLifecycle } from '../../core/compose/features/lifecycle';
import { createEmitter } from '../../core/state/emitter';
import type { createPressMotion as CreatePressMotion } from './press-motion';
import createIconButton from '../icon-button/icon-button';
import createButton from '../button';
import {
  ButtonGroupConfig,
  ButtonGroupComponent,
  ButtonGroupVariant,
  ButtonGroupOrientation,
  ButtonGroupDensity,
  ButtonGroupEvent,
  ButtonGroupChangeEvent,
  ButtonGroupKind,
  ButtonGroupSelection,
  ButtonGroupItemConfig
} from './types';
import { ButtonComponent } from '../button/types';
import {
  createBaseConfig,
  getContainerConfig,
  getSizeStyles,
  getButtonConfig
} from './config';
import {
  BUTTON_GROUP_DEFAULTS,
  BUTTON_GROUP_DENSITY,
  BUTTON_GROUP_EXPANDED_RATIO,
  BUTTON_GROUP_COMPRESSION_LIMIT
} from './constants';

/**
 * A button or icon button in the group, with the item config and index the
 * group attaches to it. Icon buttons expose select()/deselect() on their API;
 * buttons may carry toggleState.
 */
type GroupButton = ButtonComponent & {
  _groupConfig?: ButtonGroupItemConfig;
  _groupIndex?: number;
  toggleState?: {
    isToggle?: () => boolean;
    select: () => void;
    deselect: () => void;
  };
  select?: () => void;
  deselect?: () => void;
};

type PressMotion = ReturnType<typeof CreatePressMotion>;
let pressMotionFactory: typeof CreatePressMotion | undefined;
let pressMotionLoad: Promise<typeof CreatePressMotion> | undefined;
const loadPressMotion = (): Promise<typeof CreatePressMotion> =>
  (pressMotionLoad ??= import('./press-motion').then(mod => (pressMotionFactory = mod.createPressMotion)));

/**
 * Creates a new Button Group component
 *
 * The Button Group component provides a container for grouping related action buttons.
 * A standard group holds related actions, each button acting on its own; a
 * connected group (`kind: "connected"`, with `selection`) is M3's replacement for
 * the segmented button, which is deprecated.
 *
 * Per Material Design 3 specifications:
 * - Standard groups space their buttons (18/12/8/8/8dp by size) and a
 *   pressed button briefly widens while its neighbours narrow
 * - Connected groups space their buttons 2dp apart with square inner
 *   corners and round outer corners; a selected button becomes a pill
 * - All buttons share the same variant, size and shape
 * - Supports horizontal and vertical orientations
 * - Supports density scaling (4dp per step)
 *
 * @param {ButtonGroupConfig} config - Button Group configuration
 * @returns {ButtonGroupComponent} Button Group component instance
 *
 * @example
 * // Create a horizontal button group for text formatting
 * const formattingTools = createButtonGroup({
 *   buttons: [
 *     { icon: boldIcon, ariaLabel: 'Bold' },
 *     { icon: italicIcon, ariaLabel: 'Italic' },
 *     { icon: underlineIcon, ariaLabel: 'Underline' }
 *   ],
 *   variant: 'outlined',
 *   ariaLabel: 'Text formatting options'
 * });
 *
 * // Listen for button clicks
 * formattingTools.on('click', (event) => {
 *   console.log('Button clicked:', event.index);
 * });
 *
 * @example
 * // Create a vertical button group with text labels
 * const navigationGroup = createButtonGroup({
 *   buttons: [
 *     { text: 'Previous', icon: prevIcon },
 *     { text: 'Play', icon: playIcon },
 *     { text: 'Next', icon: nextIcon }
 *   ],
 *   orientation: 'vertical',
 *   variant: 'tonal'
 * });
 *
 * @category Components
 */
const createButtonGroup = (config: ButtonGroupConfig = {}): ButtonGroupComponent => {
  // Process configuration
  const baseConfig = createBaseConfig(config);
  const emitter = createEmitter();

  // Track current state
  let currentVariant: ButtonGroupVariant = baseConfig.variant || BUTTON_GROUP_DEFAULTS.VARIANT;
  let currentOrientation: ButtonGroupOrientation = baseConfig.orientation || BUTTON_GROUP_DEFAULTS.ORIENTATION;
  let currentDensity: ButtonGroupDensity = baseConfig.density || BUTTON_GROUP_DEFAULTS.DENSITY;
  const kind: ButtonGroupKind = baseConfig.kind || BUTTON_GROUP_DEFAULTS.KIND;
  const selection: ButtonGroupSelection = baseConfig.selection || BUTTON_GROUP_DEFAULTS.SELECTION;
  const required = Boolean(baseConfig.required);
  const selectedValues = new Set<string>();

  try {
    // Create the base component with container element
    const component = pipe(
      createBase,
      withEvents(),
      withElement(getContainerConfig(baseConfig)),
      withLifecycle()
    )(baseConfig);

    // Material 3 size, kind and density tokens (height, gap, corners). The
    // density property is cleared first: a group returned to the default must
    // inherit a container's density again rather than keep the old value.
    const applySizeStyles = (density: ButtonGroupDensity) => {
      component.element.style.removeProperty(`--${baseConfig.prefix}-density`);
      Object.entries(getSizeStyles(baseConfig.prefix, baseConfig.size, kind, density)).forEach(([prop, value]) => {
        component.element.style.setProperty(prop, value);
      });
    };
    applySizeStyles(currentDensity);

    // Create buttons
    const buttons: GroupButton[] = [];
    const buttonConfigs = baseConfig.buttons || [];
    const totalButtons = buttonConfigs.length;

    const valueOf = (button: GroupButton): string => {
      const config = button._groupConfig;
      return String(config?.value ?? config?.id ?? button._groupIndex);
    };

    // Equal width gives every text button the widest one's natural width.
    // The group lays out as a grid whose columns share one width: in an
    // auto-sized grid the fr tracks resolve to the widest item's max-content,
    // so no width is measured or written — labels can change and an
    // ancestor's CSS zoom scales rendering without touching the share. Icon
    // buttons take an auto track of their own, and a column is one width
    // already, so the vertical orientation is left as it lays out.
    const equalWidth = Boolean(baseConfig.equalWidth);
    const applyEqualWidthTracks = () => {
      if (!equalWidth) return;
      // Written once per render from the item kinds: text buttons share the
      // fr tracks, icon buttons keep their own width.
      component.element.style.gridTemplateColumns = buttons
        .map(button => button.element.classList.contains(`${baseConfig.prefix}-button`) ? "1fr" : "auto")
        .join(" ");
    };

    // The buttons carry the M3 toggle colours and shapes themselves; the group
    // only owns which of them is selected.
    const applySelectedState = (button: GroupButton, selected: boolean) => {
      const selectedClass = `${baseConfig.prefix}-button-group__button--selected`;
      button.element.classList.toggle(selectedClass, selected);
      button.element.setAttribute('aria-pressed', String(selected));
      const toggleState = button.toggleState;
      if (toggleState?.isToggle?.()) {
        if (selected) toggleState.select();
        else toggleState.deselect();
      } else if (typeof button.setSelected === 'function') {
        button.setSelected(selected);
      } else {
        // Icon buttons expose select()/deselect() on their public API and
        // keep toggleState internal.
        if (selected) button.select?.();
        else button.deselect?.();
      }
    };

    const expandedRatio = baseConfig.expandedRatio ?? BUTTON_GROUP_EXPANDED_RATIO;
    let pressMotion: PressMotion | undefined;
    let destroyed = false;
    let fallbackAnims: Animation[] = [];
    let fallbackPointer: number | undefined;
    let fallbackRelease: (() => void) | undefined;
    const clearFallback = () => {
      if (!fallbackAnims.length && fallbackPointer === undefined) return;
      for (const anim of fallbackAnims) anim.cancel();
      fallbackAnims = [];
      fallbackPointer = undefined;
      fallbackRelease = undefined;
      component.element.ownerDocument.removeEventListener('pointerup', releaseFallback);
      component.element.ownerDocument.removeEventListener('pointercancel', releaseFallback);
      if (equalWidth) component.element.style.removeProperty('display');
    };
    const releaseFallback = (event: PointerEvent) => {
      if (event.pointerId !== fallbackPointer) return;
      const runRelease = fallbackRelease;
      fallbackPointer = undefined;
      fallbackRelease = undefined;
      component.element.ownerDocument.removeEventListener('pointerup', releaseFallback);
      component.element.ownerDocument.removeEventListener('pointercancel', releaseFallback);
      runRelease?.();
    };
    const applyFallbackPress = (index: number, event: PointerEvent) => {
      const view = component.element.ownerDocument.defaultView;
      if (!view || !component.element.isConnected || typeof buttons[index]?.element.animate !== 'function') return;
      const neutral = buttons.map(item => {
        const el = item.element;
        const style = view.getComputedStyle(el);
        const width = el.getBoundingClientRect().width;
        const icon = el.classList.contains(`${baseConfig.prefix}-icon-button`) ? el.querySelector('svg') : null;
        const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
        return {
          width,
          left: parseFloat(style.paddingLeft),
          right: parseFloat(style.paddingRight),
          iconRoom: icon ? Math.max(0, width - icon.getBoundingClientRect().width - borders) : 0,
        };
      });
      if (neutral.some(box => !box.width)) return;
      const style = view.getComputedStyle(component.element);
      const rtl = style.direction === 'rtl';
      const deltas = neutral.map(() => ({ width: 0, left: 0, right: 0 }));
      const middle = index > 0 && index < neutral.length - 1;
      const share = expandedRatio * neutral[index]!.width / (middle ? 2 : 1);
      const transfer = (neighbor: number, side: 'left' | 'right') => {
        const source = neutral[neighbor];
        if (!source) return;
        const padding = source[side];
        const amount = Math.min(share, BUTTON_GROUP_COMPRESSION_LIMIT, padding || source.iconRoom);
        deltas[neighbor]!.width -= amount;
        if (padding) deltas[neighbor]![side] -= amount;
        deltas[index]!.width += amount;
      };
      transfer(index - 1, rtl ? 'left' : 'right');
      transfer(index + 1, rtl ? 'right' : 'left');
      const keyframe = (i: number, scale: 0 | 1): Keyframe => {
        const width = `${Math.max(0, neutral[i]!.width + deltas[i]!.width * scale)}px`;
        return {
          width,
          minWidth: width,
          maxWidth: width,
          paddingLeft: `${Math.max(0, neutral[i]!.left + deltas[i]!.left * scale)}px`,
          paddingRight: `${Math.max(0, neutral[i]!.right + deltas[i]!.right * scale)}px`,
        };
      };
      const reduced = Boolean(view.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      const durationOf = (phase: 'press' | 'release') => {
        const raw = style.getPropertyValue(`--${baseConfig.prefix}-button-group-${phase}-duration`).trim();
        return reduced ? 0 : Math.max(0, (parseFloat(raw) || 0) * (raw.endsWith('ms') ? 1 : 1000));
      };
      if (equalWidth) component.element.style.display = 'inline-flex';
      const pressDuration = durationOf('press');
      fallbackAnims = buttons.map((item, i) =>
        item.element.animate([keyframe(i, 0), keyframe(i, 1)], { duration: pressDuration, easing: 'ease-out', fill: 'both' })
      );
      fallbackPointer = event.pointerId;
      fallbackRelease = () => {
        const releaseDuration = durationOf('release');
        const prev = fallbackAnims;
        if (!releaseDuration) {
          clearFallback();
          return;
        }
        const next = buttons.map((item, i) =>
          item.element.animate([keyframe(i, 1), keyframe(i, 0)], { duration: releaseDuration, easing: 'ease-out', fill: 'both' })
        );
        for (const anim of prev) anim.cancel();
        fallbackAnims = next;
        const done = () => { if (fallbackAnims === next) clearFallback(); };
        if (typeof next[0]?.finished?.then === 'function') void next[0].finished.then(done, done);
        else done();
      };
      component.element.ownerDocument.addEventListener('pointerup', releaseFallback);
      component.element.ownerDocument.addEventListener('pointercancel', releaseFallback);
    };
    const cancelPressMotion = () => {
      clearFallback();
      pressMotion?.cancel();
    };
    if (kind === 'standard' && expandedRatio > 0) {
      const prefetch = () => {
        if (!destroyed && currentOrientation === 'horizontal' && !pressMotionFactory) {
          void loadPressMotion();
        }
      };
      if (typeof window !== 'undefined' && component.element.ownerDocument.defaultView &&
          currentOrientation === 'horizontal' && !pressMotionFactory) {
        queueMicrotask(prefetch);
      }
      component.element.addEventListener('pointerenter', prefetch, { once: true });
      component.element.addEventListener('focusin', prefetch, { once: true });
    }

    const emitChange = (button?: ButtonComponent, originalEvent?: Event) => {
      const selected = buttons.filter(b => selectedValues.has(valueOf(b)));
      const changeEvent: ButtonGroupChangeEvent = {
        buttonGroup,
        values: selected.map(valueOf),
        value: selection === 'multi' ? selected.map(valueOf) : (selected[0] ? valueOf(selected[0]) : null),
        selected,
        button,
        originalEvent
      };
      emitter.emit('change', changeEvent);
    };

    /**
     * Applies a selection change; returns false when nothing changed. Emits
     * `change` for a click, which passes the button; select(), deselect() and
     * toggle() pass none and are silent, as a native control set by script.
     */
    const setSelected = (value: string, selected: boolean, button?: ButtonComponent, originalEvent?: Event): boolean => {
      if (selection === 'none') return false;
      const target = buttons.find(b => valueOf(b) === value);
      if (!target) return false;
      if (selected === selectedValues.has(value)) return false;
      if (!selected && required && selectedValues.size === 1) return false;
      if (selected && selection === 'single') {
        for (const other of buttons) {
          const otherValue = valueOf(other);
          if (otherValue !== value && selectedValues.has(otherValue)) {
            selectedValues.delete(otherValue);
            applySelectedState(other, false);
          }
        }
      }
      if (selected) selectedValues.add(value);
      else selectedValues.delete(value);
      applySelectedState(target, selected);
      if (baseConfig.labels === "selected") cancelPressMotion();
      if (button) emitChange(button, originalEvent);
      return true;
    };

    buttonConfigs.forEach((buttonConfig, index) => {
      const resolvedConfig = getButtonConfig(
        buttonConfig,
        index,
        totalButtons,
        baseConfig
      );
      const selectable = selection !== 'none';
      // Narrowed on `!text` rather than a boolean, so the union in
      // ButtonGroupItemConfig picks the member that requires ariaLabel --
      // which is exactly the case that becomes an icon button. A boolean
      // flag would carry no type information and the label could be absent.
      // Icon-only items are icon buttons (the Material spec allows both in a
      // group); they carry their own toggle state and selected icon.
      const button = (buttonConfig.text === undefined && buttonConfig.icon
        ? createIconButton({
            ...resolvedConfig,
            // Keep the typed explicit-label contract; runtime callers without
            // one receive the same value fallback as the custom element.
            ariaLabel: buttonConfig.ariaLabel ?? buttonConfig.value,
            toggle: selectable,
            toggleOnClick: false,
            selectedIcon: buttonConfig.selectedIcon,
            variant: resolvedConfig.variant === 'text' ? 'standard' : resolvedConfig.variant
          })
        : createButton({
            ...resolvedConfig,
            toggle: selectable,
            toggleOnClick: false
          })) as unknown as GroupButton;
      button._groupConfig = buttonConfig;
      button._groupIndex = index;
      if (selectable) {
        button.element.setAttribute('aria-pressed', 'false');
      }
      button.element.addEventListener('pointerdown', (event) => {
        if (kind !== 'standard' || expandedRatio <= 0 || currentOrientation !== 'horizontal' ||
            button.disabled?.isDisabled() || event.button !== 0) return;
        if (pressMotionFactory && !fallbackAnims.length) {
          pressMotion ??= pressMotionFactory(component.element, buttons.map(item => item.element), baseConfig.prefix, expandedRatio);
          pressMotion.press(index, event);
          return;
        }
        void loadPressMotion();
        if (fallbackAnims.length) clearFallback();
        applyFallbackPress(index, event);
      });
      // The forwarder hands a { event, element, originalEvent } payload, not
      // the DOM event. This read the whole payload and stored it as
      // `ButtonGroupEvent.originalEvent`, which is declared `Event` -- so the
      // field held a plain object and `.target` or `.preventDefault()` on it
      // did nothing. Destructured now, which is what the declared type says.
      button.on('click', ({ originalEvent }) => {
        if (!button.disabled?.isDisabled()) {
          const groupEvent: ButtonGroupEvent = {
            buttonGroup: buttonGroup,
            button: button,
            index: index,
            originalEvent: originalEvent
          };
          emitter.emit('click', groupEvent);
          if (selection !== 'none') {
            const value = valueOf(button);
            const isSelected = selectedValues.has(value);
            if (selection === 'single') {
              if (!isSelected) setSelected(value, true, button, originalEvent);
              else if (!required) setSelected(value, false, button, originalEvent);
            } else {
              setSelected(value, !isSelected, button, originalEvent);
            }
          }
        }
      });
      button.on('focus', ({ originalEvent }) => {
        const groupEvent: ButtonGroupEvent = {
          buttonGroup: buttonGroup,
          button: button,
          index: index,
          originalEvent: originalEvent
        };
        emitter.emit('focus', groupEvent);
      });
      button.on('blur', ({ originalEvent }) => {
        const groupEvent: ButtonGroupEvent = {
          buttonGroup: buttonGroup,
          button: button,
          index: index,
          originalEvent: originalEvent
        };
        emitter.emit('blur', groupEvent);
      });
      component.element.appendChild(button.element);
      buttons.push(button);
    });
    applyEqualWidthTracks();

    // Initial selection, without events
    if (selection !== 'none') {
      buttons.forEach(button => {
        const config = button._groupConfig;
        if (config?.selected && (selection === 'multi' || selectedValues.size === 0)) {
          selectedValues.add(valueOf(button));
          applySelectedState(button, true);
        }
      });
    }

    const updateVariant = (variant: ButtonGroupVariant) => {
      // Update container class
      const variantClasses = ['filled', 'tonal', 'outlined', 'elevated', 'text'];
      variantClasses.forEach(v => {
        component.element.classList.remove(`${baseConfig.prefix}-button-group--${v}`);
      });
      component.element.classList.add(`${baseConfig.prefix}-button-group--${variant}`);
      component.element.setAttribute('data-variant', variant);

      // Update each button's variant
      buttons.forEach(button => {
        button.setVariant(variant);
      });

      currentVariant = variant;
    };

    /**
     * Updates the orientation of the button group
     * @param {ButtonGroupOrientation} orientation - New orientation
     * @private
     */
    const updateOrientation = (orientation: ButtonGroupOrientation) => {
      if (orientation !== currentOrientation) cancelPressMotion();
      component.element.classList.remove(
        `${baseConfig.prefix}-button-group--horizontal`,
        `${baseConfig.prefix}-button-group--vertical`
      );
      component.element.classList.add(`${baseConfig.prefix}-button-group--${orientation}`);
      component.element.setAttribute('data-orientation', orientation);
      currentOrientation = orientation;
    };

    /**
     * Updates the density of the button group
     * @param {ButtonGroupDensity} density - New density
     * @private
     */
    const updateDensity = (density: ButtonGroupDensity) => {
      // Remove existing density classes
      Object.values(BUTTON_GROUP_DENSITY).forEach(d => {
        if (d !== BUTTON_GROUP_DENSITY.DEFAULT) {
          component.element.classList.remove(`${baseConfig.prefix}-button-group--density-${d}`);
        }
      });

      // Add new density class if not default
      if (density !== BUTTON_GROUP_DENSITY.DEFAULT) {
        component.element.classList.add(`${baseConfig.prefix}-button-group--density-${density}`);
      }

      // Update data attribute
      component.element.setAttribute('data-density', density);

      applySizeStyles(density);
      currentDensity = density;
    };

    // Create the component API
    const buttonGroup: ButtonGroupComponent = {
      element: component.element,
      buttons,

      getButton(index: number) {
        return buttons[index];
      },

      getButtonById(id: string) {
        return buttons.find(button => {
          const config = button._groupConfig;
          return config?.id === id || config?.value === id;
        });
      },

      getVariant() {
        return currentVariant;
      },

      setVariant(variant: ButtonGroupVariant) {
        if (variant !== currentVariant) cancelPressMotion();
        updateVariant(variant);
        return this;
      },

      getOrientation() {
        return currentOrientation;
      },

      setOrientation(orientation: ButtonGroupOrientation) {
        updateOrientation(orientation);
        return this;
      },

      getDensity() {
        return currentDensity;
      },

      setDensity(density: ButtonGroupDensity) {
        if (density !== currentDensity) cancelPressMotion();
        updateDensity(density);
        return this;
      },

      enable() {
        component.element.classList.remove(`${baseConfig.prefix}-button-group--disabled`);
        buttons.forEach(button => {
          // Only enable if not individually disabled
          const config = button._groupConfig;
          if (!config?.disabled) {
            button.enable();
          }
        });
        return this;
      },

      isDisabled() {
        return component.element.classList.contains(`${baseConfig.prefix}-button-group--disabled`);
      },

      disable() {
        component.element.classList.add(`${baseConfig.prefix}-button-group--disabled`);
        buttons.forEach(button => {
          button.disable();
        });
        return this;
      },

      enableButton(index: number) {
        const button = buttons[index];
        if (button) {
          button.enable();
        }
        return this;
      },
      getValue() {
        const values = this.getSelected();
        return selection === 'multi' ? values : (values[0] ?? null);
      },
      getSelected() {
        return buttons.filter(b => selectedValues.has(valueOf(b))).map(valueOf);
      },
      isSelected(value: string) {
        return selectedValues.has(value);
      },
      select(value: string) {
        // A value no button carries clears the selection, as for the other
        // selection components, silently, with a warning in
        // development; the segmented button does the same. A required
        // group cannot be emptied, so there it changes nothing: collapsing the
        // selection to one value is a side effect the caller did not ask for.
        if (selection !== 'none' && !buttons.some(button => valueOf(button) === value)) {
          warnUnknownValue('button group', value);
          if (!required) [...selectedValues].forEach(selected => setSelected(selected, false));
          return this;
        }
        setSelected(value, true);
        return this;
      },
      deselect(value: string) {
        setSelected(value, false);
        return this;
      },
      toggle(value: string) {
        setSelected(value, !selectedValues.has(value));
        return this;
      },
      getKind() {
        return kind;
      },
      getSelection() {
        return selection;
      },

      disableButton(index: number) {
        const button = buttons[index];
        if (button) {
          button.disable();
        }
        return this;
      },

      on(event, handler) {
        emitter.on(event, handler);
        return this;
      },

      off(event, handler) {
        emitter.off(event, handler);
        return this;
      },

      destroy() {
        destroyed = true;
        cancelPressMotion();

        if (equalWidth) component.element.style.removeProperty("grid-template-columns");

        // Destroy all buttons
        buttons.forEach(button => {
          button.destroy();
        });

        // Clear buttons array
        buttons.length = 0;

        // Clear emitter
        emitter.clear();

        // Destroy base component
        component.lifecycle.destroy();
      }
    };

    // The on map is the listeners registered at creation, ahead of any
    // listener the caller adds afterwards.
    if (baseConfig.on?.click) buttonGroup.on("click", baseConfig.on.click);
    if (baseConfig.on?.focus) buttonGroup.on("focus", baseConfig.on.focus);
    if (baseConfig.on?.blur) buttonGroup.on("blur", baseConfig.on.blur);
    if (baseConfig.on?.change) buttonGroup.on("change", baseConfig.on.change);

    return buttonGroup;
  } catch (error) {
    console.error('Button Group creation error:', error);
    throw new Error(`Failed to create button group: ${(error as Error).message}`);
  }
};

export default createButtonGroup;
