Section: Fixed

**Svelte hydration keeps focus.** `src/svelte/runtime.ts` now captures the focused host or shadow control before Svelte 5's `<svelte:element>` moves the host during hydration and restores it before `define()` upgrades the element (with a post-upgrade fallback), while leaving unfocused pages and outside focus untouched.
