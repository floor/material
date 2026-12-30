// src/components/divider/features.ts
import type { BaseComponent, ElementComponent } from '../../core/compose/component';
import { DividerConfig } from './config';
// Each enhancer adds one slice, so the slice is what it declares. Naming the
// whole interface -- as `Partial<DividerComponent>`, which is what these used
// to return -- claims members the enhancer does not add, and forced every
// setter below to cast its own `this` back to the finished component.
import { DividerOrientation, DividerInset, DividerStyle } from './types';

type Orientation = 'horizontal' | 'vertical';
type Variant = 'full-width' | 'inset' | 'middle-inset';

const ORIENTATIONS: Orientation[] = ['horizontal', 'vertical'];
const VARIANTS: Variant[] = ['full-width', 'inset', 'middle-inset'];
const DEFAULT_INSET = 16;

/**
 * Renders the divider from its config, which holds the current orientation,
 * variant, thickness and insets. Every setter updates the config and calls this,
 * so no setter can leave the classes, sizes or margins of an earlier state.
 */
const applyLayout = (component: ElementComponent & BaseComponent, config: DividerConfig) => {
  const { element } = component;
  const base = component.getClass('divider');
  const orientation = config.orientation || 'horizontal';
  const variant = config.variant || 'full-width';
  const thickness = config.thickness || 1;
  const horizontal = orientation === 'horizontal';

  ORIENTATIONS.forEach(name => element.classList.toggle(`${base}--${name}`, name === orientation));
  VARIANTS.forEach(name => element.classList.toggle(`${base}--${name}`, name === variant));

  // An <hr> is a horizontal separator unless told otherwise.
  if (horizontal) element.removeAttribute('aria-orientation');
  else element.setAttribute('aria-orientation', 'vertical');

  const style = element.style;
  style.marginLeft = style.marginRight = style.marginTop = style.marginBottom = '';
  style.marginInlineStart = style.marginInlineEnd = style.marginBlockStart = style.marginBlockEnd = '';

  const cross = horizontal ? 'height' : 'width';
  const main = horizontal ? 'width' : 'height';
  style[cross] = `${thickness}px`;
  style[main] = '100%';

  // An explicit inset applies on every variant, including full-width. With
  // none, a full-width divider stays at the edges. Named variants keep their
  // defaults: inset is 16/0, middle-inset is 16/16. One explicit side leaves
  // the other at 0 on a full-width divider, not at the named default.
  const explicit = config.insetStart !== undefined || config.insetEnd !== undefined;
  if (variant !== 'full-width' || explicit) {
    const insetStart = config.insetStart !== undefined
      ? config.insetStart
      : (variant === 'full-width' ? 0 : DEFAULT_INSET);
    const insetEnd = config.insetEnd !== undefined
      ? config.insetEnd
      : (variant === 'middle-inset' ? DEFAULT_INSET : 0);
    // Logical: the start inset is on the right in right-to-left
    style[horizontal ? 'marginInlineStart' : 'marginBlockStart'] = `${insetStart}px`;
    style[horizontal ? 'marginInlineEnd' : 'marginBlockEnd'] = `${insetEnd}px`;
    // width or height 100% plus the margins overflows a block. width:auto
    // fills a block, but on a flex item it is the content size, so an empty
    // horizontal line in a row collapses to 0. Subtract the insets from the
    // full size on both axes.
    style[main] = `calc(100% - ${insetStart + insetEnd}px)`;
  }
};

export const withOrientation = (config: DividerConfig) =>
  <C extends ElementComponent & BaseComponent>(component: C): C & DividerOrientation => {
    applyLayout(component, config);

    return {
      ...component,

      getOrientation() {
        return config.orientation || 'horizontal';
      },

      setOrientation(newOrientation: Orientation) {
        config.orientation = newOrientation;
        applyLayout(component, config);
        return this;
      }
    };
  };

export const withInset = (config: DividerConfig) =>
  <C extends ElementComponent & BaseComponent & DividerOrientation>(component: C): C & DividerInset => ({
    ...component,

    getVariant() {
      return config.variant || 'full-width';
    },

    setVariant(newVariant: Variant) {
      config.variant = newVariant;
      applyLayout(component, config);
      return this;
    },

    setInset(insetStart?: number | null, insetEnd?: number | null) {
      if (insetStart !== undefined) config.insetStart = insetStart ?? undefined;
      if (insetEnd !== undefined) config.insetEnd = insetEnd ?? undefined;
      applyLayout(component, config);
      return this;
    }
  });

export const withStyle = (config: DividerConfig) =>
  <C extends ElementComponent & BaseComponent & DividerOrientation & DividerInset>(component: C): C & DividerStyle => {
    // Apply custom color if provided
    if (config.color) {
      component.element.style.backgroundColor = config.color;
    }

    return {
      ...component,

      setThickness(newThickness: number) {
        config.thickness = newThickness;
        applyLayout(component, config);
        return this;
      },

      setColor(color: string) {
        component.element.style.backgroundColor = color;
        return this;
      }
    };
  };
