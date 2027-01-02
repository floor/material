// src/ssr/host-browser.ts
/** Browser export condition for `material/ssr/host`: inert pass-through with zero server code. */
import type { ReactHostResult, ServerHostInput } from "./host";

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
