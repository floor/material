import { describe, writeLive, type ComponentSpec } from "../elements/adapter";
import type { DefineOptions } from "../elements";
import { createAdapter, type PrepareDefaults } from "./runtime";
import { namedSlots } from "./slots";

/** Direct callers can supply any spec, including ones with dependent properties. */
export const adapter = (
  spec: ComponentSpec,
  define: (options?: DefineOptions) => string,
  ownEventsOnly = false,
  prepareDefaults?: PrepareDefaults,
) => createAdapter(spec, define, describe(spec), writeLive, spec.slots?.length ? namedSlots(spec.slots) : undefined, ownEventsOnly, prepareDefaults);
