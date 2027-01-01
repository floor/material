import { writeLive, writeOrdinaryLive, type ComponentSpec } from "../elements/adapter";
import type { DefineOptions } from "../elements";
import { createAdapter, type PrepareDefaults } from "./runtime";
import { namedSlots } from "./slots";

// The list publishes both aliases even when the app binds just one. A stale
// local array must not undo a new single selection on the next render.
export const writeListLive: typeof writeOrdinaryLive = (node, described, read) => {
  const value = read("value");
  const values = read("values");
  if (value !== undefined && Array.isArray(values) && (values[0] ?? null) !== value) {
    writeOrdinaryLive(node, described, key => key === "value" ? value : undefined);
  } else {
    writeOrdinaryLive(node, described, read);
  }
};

/** Direct callers can supply any spec, including ones with dependent properties. */
export const adapter = (
  spec: ComponentSpec,
  define: (options?: DefineOptions) => string,
  ownEventsOnly = false,
  prepareDefaults?: PrepareDefaults,
) => createAdapter(spec, define, spec.name === "list" ? writeListLive : writeLive,
  spec.slots?.length ? namedSlots(spec.slots) : undefined, ownEventsOnly, prepareDefaults);
