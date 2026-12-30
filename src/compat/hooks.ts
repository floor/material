import type { RippleController } from "../core/compose/features/ripple";
import type { SelectConfig, SelectDivider, SelectOption } from "../components/select/types";
import type { SnackbarConfig } from "../components/snackbar/types";
import type { TooltipConfig } from "../components/tooltip/types";

interface AppearanceCompat {
  caret(target: Element, surface: HTMLElement, arrow: HTMLDivElement | null, config: TooltipConfig): HTMLDivElement | null;
  dialAnchor(dialog: HTMLElement, anchor: HTMLElement): void;
  dial(dialog: HTMLElement, spring: string | undefined, animate: boolean): void;
  dialOption(dialog: HTMLElement, spring: string | null): void;
  select(source: HTMLElement, config: SelectConfig<SelectOption | SelectDivider>): ((surface: HTMLElement) => void) | undefined;
  list(root: HTMLElement, tone: string | undefined, rowSpacing: string | undefined): void;
  cardRipple(root: HTMLElement, ripple: RippleController, refuse: (event: Event) => void): () => void;
  snackbar(surface: HTMLElement, button: HTMLElement, config: SnackbarConfig): void;
  carry(surface: HTMLElement): void;
  clear(surface: HTMLElement): void;
}

export let compat: AppearanceCompat | undefined;

export function registerAppearanceCompat(resolver: AppearanceCompat): void {
  compat = resolver;
}
