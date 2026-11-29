// scripts/direction-late-mount-entry.ts
// The browser entry check-direction-late-mount.ts bundles: a factory and the
// direction subscription from the same copy of the core, on the window.
import createButton from "../src/components/button/index";
import { onDirectionChange } from "../src/core/dom/direction";

/* eslint-disable @typescript-eslint/no-explicit-any -- the page reads these off the window. */
(window as any).lib = { createButton, onDirectionChange };
