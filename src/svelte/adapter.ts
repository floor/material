import { writeLive, type ComponentSpec } from "../elements/adapter";
import type { DefineOptions } from "../elements";
import { createAdapter, type PrepareDefaults } from "./runtime";

/** Direct callers can supply any spec, including ones with dependent properties. */
export const adapter = (
  spec: ComponentSpec,
  define: (options?: DefineOptions) => string,
  ownEventsOnly = false,
  prepareDefaults?: PrepareDefaults,
) => createAdapter(spec, define, writeLive, ownEventsOnly, prepareDefaults);
