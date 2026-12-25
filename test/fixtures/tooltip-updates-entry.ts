// test/fixtures/tooltip-updates-entry.ts
// The browser entry check-tooltip-updates.ts bundles: the `<m-tooltip>`
// element definition and the shadow stylesheet registry it adopts.
import { defineTooltip } from "../../src/elements/tooltip";
import { registerStyles } from "../../src/elements/styles";

/* eslint-disable @typescript-eslint/no-explicit-any -- the page reads the definitions off the window. */
const w = window as any;
w.el = { defineTooltip, registerStyles };
w.ready = true;
