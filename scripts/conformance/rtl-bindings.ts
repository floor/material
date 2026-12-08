// scripts/conformance/rtl-bindings.ts
import type { Probe } from "./matrix-types";

type Twin = { id: string; case: string; probe: Probe };

// These fixture cases use the LTR row's configuration with direction set to RTL.
export const rtlTwins: readonly Twin[] = [
  { id: "app-bar/leading-inset/small", case: "small/rtl", probe: { part: "leading", relativeTo: "root", inset: "right" } },
  { id: "top-app-bar/leading-space/small/rest", case: "small/rtl", probe: { part: "leading", relativeTo: "root", inset: "right" } },
  { id: "top-app-bar/title-inset/large-no-leading/rest", case: "large/no-leading-rtl", probe: { part: "title", relativeTo: "root", inset: "right" } },
  { id: "top-app-bar/title-inset/medium-no-leading/rest", case: "medium/no-leading-rtl", probe: { part: "title", relativeTo: "root", inset: "right" } },
  { id: "top-app-bar/trailing-space/small/rest", case: "small/rtl", probe: { part: "lastTrailing", relativeTo: "root", inset: "left" } },
  { id: "bottom-app-bar/end-padding/no-fab/rest", case: "plain/rtl", probe: { part: "root", style: "paddingLeft" } },
  { id: "carousel/inline-padding/centered-hero/rest", case: "hero-center/rtl", probe: { part: "first", relativeTo: "root", inset: "right" } },
  { id: "carousel/inline-padding/hero/rest", case: "hero/rtl", probe: { part: "first", relativeTo: "root", inset: "right" } },
  { id: "carousel/inline-padding/multi-browse/rest", case: "multi-browse/rtl", probe: { part: "first", relativeTo: "root", inset: "right" } },
  { id: "carousel/inline-padding/uncontained/rest", case: "uncontained/rtl", probe: { part: "first", relativeTo: "root", inset: "right" } },
  // In RTL the second item is left of the first, so take the right gap from the second item.
  { id: "carousel/item-gap/centered-hero/rest", case: "hero-center/rtl", probe: { part: "second", relativeTo: "first", gap: "right" } },
  { id: "carousel/item-gap/hero/rest", case: "hero/rtl", probe: { part: "second", relativeTo: "first", gap: "right" } },
  { id: "carousel/item-gap/multi-browse/rest", case: "multi-browse/rtl", probe: { part: "second", relativeTo: "first", gap: "right" } },
  { id: "carousel/item-gap/uncontained/rest", case: "uncontained/rtl", probe: { part: "second", relativeTo: "first", gap: "right" } },
  // The standard list fixture defaults to three lines in its RTL case.
  { id: "list/divider-leading-space/standard/rest", case: "standard/rtl", probe: { part: "divider", relativeTo: "content", inset: "right" } },
  { id: "list/divider-trailing-space/inset/rest", case: "standard/rtl", probe: { part: "divider", relativeTo: "content", inset: "left" } },
  { id: "list/trailing-space/three-line/rest", case: "standard/rtl", probe: { part: "trailing", relativeTo: "row", inset: "left" } },
  { id: "menu/item-leading-space/segmented/rest", case: "segmented/rtl", probe: { part: "item", style: "paddingRight" } },
  { id: "menu/item-padding-left/baseline/rest", case: "baseline/rtl", probe: { part: "item", style: "paddingRight" } },
  { id: "menu/item-padding-right/baseline/rest", case: "baseline/rtl", probe: { part: "second", style: "paddingLeft" } },
  { id: "menu/item-trailing-space/segmented/rest", case: "segmented/rtl", probe: { part: "item", style: "paddingLeft" } },
  { id: "navigation-bar/indicator-trailing-space/horizontal/selected", case: "horizontal/light/rtl/selected/rest/0", probe: { part: "label", relativeTo: "indicator", inset: "left" } },
  { id: "navigation-drawer/divider-side-inset/modal/rest", case: "modal/light/rtl/selected/rest/0", probe: { part: "divider", sideInsets: "container" } },
  { id: "navigation-drawer/divider-side-inset/standard/rest", case: "standard/light/rtl/selected/rest/0", probe: { part: "divider", sideInsets: "container" } },
  { id: "navigation-rail/side-padding/modal-expanded/rest", case: "modal/light/rtl/selected/rest/0", probe: { part: "container", style: "paddingRight" } },
  { id: "side-sheet/content-padding/modal", case: "modal/rtl/start/light", probe: { part: "content", style: "paddingRight" } },
  { id: "side-sheet/header-padding/standard", case: "standard/rtl/start/light", probe: { part: "header", style: "paddingRight" } },
  { id: "toolbar/floating/start-padding", case: "floating/standard/rtl", probe: { part: "bar", style: "paddingRight" } },
];

export const skippedRtlRows = [
  {
    reason: "The RTL bottom-sheet cases use a partial sheet at the default viewport. The clearance rows use full sheets in 700 px or 752 px viewports.",
    ids: [
      "bottom-sheet/side-clearance/modal/above-640",
      "bottom-sheet/side-clearance/modal/both-references",
      "bottom-sheet/side-clearance/standard/above-640",
      "bottom-sheet/side-clearance/standard/both-references",
    ],
  },
  {
    reason: "The button fixture has no RTL case.",
    ids: [
      "button/padding-start/l",
      "button/padding-start/m",
      "button/padding-start/s",
      "button/padding-start/xl",
      "button/padding-start/xs",
    ],
  },
  {
    reason: "The list RTL case defaults to three lines. These rows read the one-line case.",
    ids: [
      "list/item-content-gap/standard/rest",
      "list/leading-space/standard/rest",
    ],
  },
  {
    reason: "The search bar RTL cases include actions. These rows use the no-actions cases.",
    ids: [
      "search/trailing-space/contained-no-actions/enabled",
      "search/trailing-space/divided-no-actions/enabled",
    ],
  },
  {
    reason: "The snackbar fixture has no RTL case.",
    ids: [
      "snackbar/close-icon-inset-end/one-line-action-close/rest",
      "snackbar/close-icon-inset-start/one-line-action-close/rest",
    ],
  },
  {
    reason: "The text-field RTL cases use the base setup. These rows use populated fields without affixes and with or without icons.",
    ids: [
      "text-field/leading-icon-text-gap/filled/rest",
      "text-field/leading-icon-text-gap/outlined/rest",
      "text-field/padding-left-with-icons/filled/rest",
      "text-field/padding-left-with-icons/outlined/rest",
      "text-field/padding-left-without-icons/filled/rest",
      "text-field/padding-left-without-icons/outlined/rest",
      "text-field/padding-right-with-icons/filled/rest",
      "text-field/padding-right-with-icons/outlined/rest",
      "text-field/padding-right-without-icons/filled/rest",
      "text-field/padding-right-without-icons/outlined/rest",
      "text-field/populated-label-left-padding/outlined/rest",
      "text-field/populated-label-right-padding/outlined/rest",
      "text-field/trailing-icon-text-gap/filled/rest",
      "text-field/trailing-icon-text-gap/outlined/rest",
    ],
  },
];
