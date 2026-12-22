import type { ComponentProps } from "svelte";
import { supportingPane } from "material/components/scaffold";
import { Button } from "material/svelte";
import Scaffold from "material/svelte/scaffold";

const ok: ComponentProps<typeof Button> = { disabled: false, onchange: (event) => { const value: string = event.detail.value; void value; } };

// @ts-expect-error disabled is a boolean
const bad: ComponentProps<typeof Button> = { disabled: "no", onchange: (event) => { const value: string = event.detail.value; void value; } };

// @ts-expect-error value is a string, not a number: fails if the payload collapsed to any
const payload: ComponentProps<typeof Button> = { onchange: (event) => { const value: number = event.detail.value; void value; } };

const scaffoldPreset: ComponentProps<typeof Scaffold> = { layout: supportingPane };
const scaffoldString: ComponentProps<typeof Scaffold> = { layout: "list-detail" };
// @ts-expect-error layout takes a preset name or LayoutDefinition, not a number
const scaffoldBad: ComponentProps<typeof Scaffold> = { layout: 123 };

export { ok, bad, payload, scaffoldPreset, scaffoldString, scaffoldBad };
