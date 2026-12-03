// scripts/progress-wave-ramp-entry.ts
// The browser entry check-progress-wave-ramp.ts bundles: the progress factory.
import { createProgress } from "../src/components/progress/index";

/* eslint-disable @typescript-eslint/no-explicit-any -- the page reads the creator off the window. */
(window as any).mtrl = { createProgress };
(window as any).ready = true;
