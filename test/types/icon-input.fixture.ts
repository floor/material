// Check wider factory inputs alongside the original config, getter and registry types.
import { createButton, createExtendedFab, createFab, createIconButton, createSlider, setIcons, getIcon, getComponentDefaults, setComponentDefaults } from "../../src";
import type { IconInput, IconInputConfig, IconInputResult, IconOverrides } from "../../src";
import type { IconManager } from "../../src/core/compose/features/icon";
import type { ButtonConfig, ButtonComponent } from "../../src/components/button/types";
import type { ExtendedFabConfig, ExtendedFabComponent } from "../../src/components/extended-fab/types";
import type { FabConfig, FabComponent } from "../../src/components/fab/types";
import type { IconButtonConfig, IconButtonComponent } from "../../src/components/icon-button/types";
import type { SliderConfig, SliderComponent } from "../../src/components/slider/types";

type Equal<A, B> = [A] extends [B] ? [B] extends [A] ? true : false : false;
type Assert<T extends true> = T;
declare const svg: SVGSVGElement;
const input: IconInput = svg;
const artwork = svg;
declare const flag: boolean;
const factory = flag ? createFab : createExtendedFab;
factory({ ariaLabel: "Search", icon: artwork });
const wrap = <F>(factory: F): F => factory;
const defaults: string | undefined = getComponentDefaults("button")?.icon;
const sliderDefault: string | undefined = getComponentDefaults("slider")?.icon;
declare const manager: IconManager;
const oldManager: IconManager = manager;
declare const oldRegistry: (icons: IconOverrides) => void;
const registry: typeof setIcons = oldRegistry;
type RegistryRead = Assert<Equal<Parameters<typeof setIcons>, [IconOverrides]>>;
setIcons({ close: artwork });
setIcons({ close: null });
const read: string = getIcon("close", "");
// @ts-expect-error a numeric glyph is not markup or an element
setIcons({ close: 5 });
// @ts-expect-error unknown registry key
setIcons({ clsoe: artwork });

declare const oldButton: (config?: ButtonConfig) => ButtonComponent;
const doubleButton: typeof createButton = oldButton;
type ButtonReads = [
  Assert<Equal<Parameters<typeof createButton>, [config?: IconInputConfig<ButtonConfig>]>>,
  Assert<Equal<ReturnType<typeof createButton>, IconInputResult<ButtonComponent>>>,
  Assert<Equal<ButtonConfig["icon"], string | undefined>>,
];
const ButtonFactory = wrap(createButton);
const ButtonLive = ButtonFactory({ ariaLabel: "Search", icon: artwork });
const ButtonText: string = ButtonLive.getIcon();
ButtonLive.setIcon(artwork).setIcon("a").setIcon(artwork);
ButtonLive.icon.setIcon(artwork).setIcon("a").setIcon(artwork);
const ButtonManagerText: string = ButtonLive.icon.getIcon();
const ButtonLegacy: ButtonComponent = ButtonFactory({ ariaLabel: "Search", icon: "a" });
// @ts-expect-error the icon cannot be a number
createButton({ ariaLabel: "Search", icon: 5 });
createButton();

declare const oldExtendedFab: (config?: ExtendedFabConfig) => ExtendedFabComponent;
const doubleExtendedFab: typeof createExtendedFab = oldExtendedFab;
type ExtendedFabReads = [
  Assert<Equal<Parameters<typeof createExtendedFab>, [config?: IconInputConfig<ExtendedFabConfig>]>>,
  Assert<Equal<ReturnType<typeof createExtendedFab>, IconInputResult<ExtendedFabComponent>>>,
  Assert<Equal<ExtendedFabConfig["icon"], string | undefined>>,
];
const ExtendedFabFactory = wrap(createExtendedFab);
const ExtendedFabLive = ExtendedFabFactory({ ariaLabel: "Search", icon: artwork });
const ExtendedFabText: string = ExtendedFabLive.getIcon();
ExtendedFabLive.setIcon(artwork).setIcon("a").setIcon(artwork);
ExtendedFabLive.icon.setIcon(artwork).setIcon("a").setIcon(artwork);
const ExtendedFabManagerText: string = ExtendedFabLive.icon.getIcon();
const ExtendedFabLegacy: ExtendedFabComponent = ExtendedFabFactory({ ariaLabel: "Search", icon: "a" });
// @ts-expect-error the icon cannot be a number
createExtendedFab({ ariaLabel: "Search", icon: 5 });
createExtendedFab();

declare const oldFab: (config: FabConfig) => FabComponent;
const doubleFab: typeof createFab = oldFab;
type FabReads = [
  Assert<Equal<Parameters<typeof createFab>, [config: IconInputConfig<FabConfig>]>>,
  Assert<Equal<ReturnType<typeof createFab>, IconInputResult<FabComponent>>>,
  Assert<Equal<FabConfig["icon"], string | undefined>>,
];
const FabFactory = wrap(createFab);
const FabLive = FabFactory({ ariaLabel: "Search", icon: artwork });
const FabText: string = FabLive.getIcon();
FabLive.setIcon(artwork).setIcon("a").setIcon(artwork);
FabLive.icon.setIcon(artwork).setIcon("a").setIcon(artwork);
const FabManagerText: string = FabLive.icon.getIcon();
const FabLegacy: FabComponent = FabFactory({ ariaLabel: "Search", icon: "a" });
// @ts-expect-error the icon cannot be a number
createFab({ ariaLabel: "Search", icon: 5 });
// @ts-expect-error a name is still required
createFab({ icon: artwork });

declare const oldIconButton: (config: IconButtonConfig) => IconButtonComponent;
const doubleIconButton: typeof createIconButton = oldIconButton;
type IconButtonReads = [
  Assert<Equal<Parameters<typeof createIconButton>, [config: IconInputConfig<IconButtonConfig>]>>,
  Assert<Equal<ReturnType<typeof createIconButton>, IconInputResult<IconButtonComponent>>>,
  Assert<Equal<IconButtonConfig["icon"], string | undefined>>,
];
const IconButtonFactory = wrap(createIconButton);
const IconButtonLive = IconButtonFactory({ ariaLabel: "Search", icon: artwork });
const IconButtonText: string = IconButtonLive.getIcon();
IconButtonLive.setIcon(artwork).setIcon("a").setIcon(artwork);
IconButtonLive.icon.setIcon(artwork).setIcon("a").setIcon(artwork);
const IconButtonManagerText: string = IconButtonLive.icon.getIcon();
const IconButtonLegacy: IconButtonComponent = IconButtonFactory({ ariaLabel: "Search", icon: "a" });
// @ts-expect-error the icon cannot be a number
createIconButton({ ariaLabel: "Search", icon: 5 });
// @ts-expect-error a name is still required
createIconButton({ icon: artwork });

declare const oldSlider: (config?: SliderConfig) => SliderComponent;
const doubleSlider: typeof createSlider = oldSlider;
type SliderReads = [
  Assert<Equal<Parameters<typeof createSlider>, [config?: IconInputConfig<SliderConfig>]>>,
  Assert<Equal<ReturnType<typeof createSlider>, IconInputResult<SliderComponent>>>,
  Assert<Equal<SliderConfig["icon"], string | undefined>>,
];
const SliderFactory = wrap(createSlider);
const SliderLive = SliderFactory({ ariaLabel: "Search", icon: artwork });
const SliderText: string = SliderLive.getIcon();
SliderLive.setIcon(artwork).setIcon("a").setIcon(artwork);
const SliderLegacy: SliderComponent = SliderFactory({ ariaLabel: "Search", icon: "a" });
// @ts-expect-error the icon cannot be a number
createSlider({ ariaLabel: "Search", icon: 5 });
createSlider();

// @ts-expect-error the selected icon is still markup
createIconButton({ ariaLabel: "Search", selectedIcon: artwork });
// @ts-expect-error track artwork is still markup
createSlider({ insetIcon: artwork });
// @ts-expect-error global defaults still take strings
setComponentDefaults("button", { icon: artwork });
