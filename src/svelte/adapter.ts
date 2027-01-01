import { describe, writeLive, writeOrdinaryLive, type ComponentSpec } from "../elements/adapter";
import type { DefineOptions } from "../elements";
import { createAdapter, type PrepareDefaults } from "./runtime";
import { namedSlots } from "./slots";

// The list publishes both aliases even when only one is bound. Remember
// which one changed, so a later render cannot replay its stale companion.
const selections = new WeakMap<HTMLElement, { value: unknown; values: unknown; key: "value" | "values" }>();
export const writeListLive: typeof writeOrdinaryLive = (node, described, read) => {
  const value = read("value");
  const values = read("values");
  if (value === undefined && values === undefined) return;
  const previous = selections.get(node);
  let key = previous?.key ?? "values";
  if (value === undefined) key = "values";
  else if (values === undefined) key = "value";
  else if (previous && value !== previous.value) {
    // Both bindings changed together: when they agree, the array also
    // carries the remaining selections. A reset of value still wins.
    key = values !== previous.values && Array.isArray(values) && values[0] === value ? "values" : "value";
  }
  else if (values !== previous?.values) key = "values";
  selections.set(node, { value, values, key });
  writeOrdinaryLive(node, described, property => property === key ? read(key) : undefined);
};

/** Direct callers can supply any spec, including ones with dependent properties. */
export const adapter = (
  spec: ComponentSpec,
  define: (options?: DefineOptions) => string,
  ownEventsOnly = false,
  prepareDefaults?: PrepareDefaults,
) => createAdapter(spec, define, describe(spec), spec.name === "list" ? writeListLive : writeLive,
  spec.slots?.length ? namedSlots(spec.slots) : undefined, ownEventsOnly, prepareDefaults);
