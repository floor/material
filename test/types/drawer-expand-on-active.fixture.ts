// expandOnActive on the drawer, its items and every adapter.
import type { ComponentProps as ReactProps } from "react";
import type { ComponentProps as SolidProps } from "solid-js";
import type { NavigationDrawerSpec, NavigationDrawerElement, NavigationDrawerItemAttributes } from "../../src/elements/navigation-drawer";
import type { NavigationDrawer as ReactNavigationDrawer } from "../../src/react/navigation-drawer";
import type { NavigationDrawerItem as ReactNavigationDrawerItem } from "../../src/react/navigation-drawer-item";
import type { NavigationDrawer as SolidNavigationDrawer } from "../../src/solid/navigation-drawer";
import type { MNavigationDrawer as VueNavigationDrawer } from "../../src/vue/navigation-drawer";
import type { SvelteProps } from "../../src/svelte/runtime";
import type { DrawerConfig, DrawerItemConfig } from "../../src/components/drawer";

type Keys = "expandOnActive";
type Options = { expandOnActive?: boolean };
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

export const element: Equals<Pick<NavigationDrawerElement, Keys>, Options> = true;
export const react: Equals<Pick<ReactProps<typeof ReactNavigationDrawer>, Keys>, Options> = true;
export const vue: Equals<Pick<InstanceType<typeof VueNavigationDrawer>["$props"], Keys>, Options> = true;
export const solid: Equals<Pick<SolidProps<typeof SolidNavigationDrawer>, Keys>, Options> = true;
export const svelte: Equals<Pick<SvelteProps<NavigationDrawerSpec>, Keys>, Options> = true;
export const item: Equals<Pick<NavigationDrawerItemAttributes, Keys>, Options> = true;
export const reactItem: Equals<Pick<ReactProps<typeof ReactNavigationDrawerItem>, Keys>, Options> = true;
export const config: Equals<Pick<DrawerConfig, Keys>, Options> = true;
export const itemConfig: Equals<Pick<DrawerItemConfig, Keys>, Options> = true;
