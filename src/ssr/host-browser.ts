// src/ssr/host-browser.ts
/** Browser export condition for `material/ssr/host`: inert pass-through with zero server code. */
import type { ReactHostResult, ServerHostInput, SolidHostResult, SvelteHostInput, SvelteHostResult, VueHostResult } from "./host";

const EMPTY_SLOTS: ReadonlyArray<readonly [string, never]> = [];

export function renderReactHost<Children = unknown>(
  input: ServerHostInput<Children>,
): ReactHostResult<Children> {
  const prefix = input.prefix ?? "m";
  return {
    tag: `${prefix}-${input.element.spec.name}`,
    attributes: input.attributes,
    children: input.children as Children,
    rendered: false,
  };
}

export function renderSvelteHost<Children = unknown, Slot = Children>(
  input: SvelteHostInput<Children, Slot>,
): SvelteHostResult<Children, Slot> {
  const prefix = input.prefix ?? "m";
  return {
    tag: `${prefix}-${input.element.spec.name}`,
    attributes: input.attributes,
    children: input.children as Children,
    slots: input.slots ?? EMPTY_SLOTS,
    rendered: false,
  };
}

export function renderSolidHost<Children = unknown>(
  input: ServerHostInput<Children>,
): SolidHostResult<Children> {
  const prefix = input.prefix ?? "m";
  return {
    tag: `${prefix}-${input.element.spec.name}`,
    attributes: input.attributes,
    children: input.children as Children,
    rendered: false,
  };
}

export function renderVueHost<Children = unknown>(
  input: ServerHostInput<Children>,
): VueHostResult<Children> {
  const prefix = input.prefix ?? "m";
  return {
    tag: `${prefix}-${input.element.spec.name}`,
    attributes: input.attributes,
    children: input.children as Children,
    rendered: false,
  };
}
