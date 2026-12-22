import { h } from "vue";
import { supportingPane } from "material/components/scaffold";
import { MButton } from "material/vue";
import { MScaffold } from "material/vue/scaffold";

export const ok = h(MButton, { disabled: false, onChange: (event) => { const value: string = event.detail.value; void value; } });

// @ts-expect-error disabled is a boolean
export const bad = h(MButton, { disabled: "no", onChange: (event) => { const value: string = event.detail.value; void value; } });

// @ts-expect-error value is a string, not a number: fails if the payload collapsed to any
export const payload = h(MButton, { onChange: (event) => { const value: number = event.detail.value; void value; } });

export const scaffoldPreset = h(MScaffold, { layout: supportingPane });
export const scaffoldString = h(MScaffold, { layout: "list-detail" });
// @ts-expect-error layout takes a preset name or LayoutDefinition, not a number
export const scaffoldBad = h(MScaffold, { layout: 123 });
