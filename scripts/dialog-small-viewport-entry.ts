// scripts/dialog-small-viewport-entry.ts
// The browser entry check-dialog-small-viewport.ts bundles: the factory and
// the element with its style registry, so a page can mount either.

import createDialog from "../src/components/dialog/index";
import { defineDialog } from "../src/elements/dialog";
import { registerStyles } from "../src/elements/styles";

/* eslint-disable @typescript-eslint/no-explicit-any -- the page reads the creator off the window. */
(window as any).createDialog = createDialog;
(window as any).defineDialog = defineDialog;
(window as any).registerStyles = registerStyles;
(window as any).ready = true;
