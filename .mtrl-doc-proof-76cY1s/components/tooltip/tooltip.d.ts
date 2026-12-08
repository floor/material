import { TooltipConfig, TooltipComponent } from "./types.js";
declare const createTooltip: (config?: TooltipConfig) => TooltipComponent;
/** The trigger already uses this text as its accessible name. */
export declare const createLabelTooltip: (target: HTMLElement, text: string) => TooltipComponent;
export default createTooltip;
