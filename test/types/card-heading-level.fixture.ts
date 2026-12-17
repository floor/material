import type { CardConfig, CardHeaderConfig, CardHeadingLevel } from "../../src/components/card";
import type { CardSpec, ElementProps } from "../../src/elements";
import type { ComponentProps } from "../../src/react/create";
import type { SolidProps } from "../../src/solid/create";
import type { VueProps } from "../../src/vue/create";
import type { SvelteProps } from "../../src/svelte/runtime";

export const level: CardHeadingLevel = 2;
export const header: CardHeaderConfig = { title: "Overview", headingLevel: level };
export const card: CardConfig = { header: { title: "Overview", headingLevel: 4 } };
export const element: ElementProps<CardSpec> = { headingLevel: 2 };
export const react: ComponentProps<CardSpec> = { headingLevel: 2 };
export const solid: SolidProps<CardSpec, HTMLElement> = { headingLevel: 3 };
export const vue: VueProps<CardSpec> = { headingLevel: 4 };
export const svelte: SvelteProps<CardSpec> = { headingLevel: 5 };
