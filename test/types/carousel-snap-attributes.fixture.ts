import type { ComponentProps as ReactProps } from "react";
import type { ComponentProps as SolidProps } from "solid-js";
import type { CarouselSpec, CarouselElement } from "../../src/elements/carousel";
import type { Carousel as ReactCarousel } from "../../src/react/carousel";
import type { Carousel as SolidCarousel } from "../../src/solid/carousel";
import type { MCarousel as VueCarousel } from "../../src/vue/carousel";
import type { SvelteProps } from "../../src/svelte/runtime";

type Keys = "snap" | "noSnap" | "loop";
type Options = { snap?: boolean; noSnap?: boolean; loop?: boolean };
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

export const element: Equals<Pick<CarouselElement, Keys>, Options> = true;
export const react: Equals<Pick<ReactProps<typeof ReactCarousel>, Keys>, Options> = true;
export const vue: Equals<Pick<InstanceType<typeof VueCarousel>["$props"], Keys>, Options> = true;
export const solid: Equals<Pick<SolidProps<typeof SolidCarousel>, Keys>, Options> = true;
export const svelte: Equals<Pick<SvelteProps<CarouselSpec>, Keys>, Options> = true;
