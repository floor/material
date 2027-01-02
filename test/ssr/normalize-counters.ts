// test/ssr/normalize-counters.ts
/**
 * Strips only the running counter digits from server-rendered HTML ids so two
 * renders of the same library component can be compared byte for byte without
 * masking any other id, attribute, style or markup difference.
 *
 * Known running counters across the components compared in the SSR fixtures:
 * - Card header title (`card-header-<N>-title`):
 *   `headerCount` in `src/components/card/content.ts` (lines 13, 149).
 * - Tabs group (`tab-tabs-<N>-<value>`, `tabx-tabs-<N>-<encoded>`,
 *   `tabpanel-tabs-<N>-<value>`, `tabpanelx-tabs-<N>-<encoded>`):
 *   `nextTabsGroupId` / `allocateTabsGroupId` in `src/components/tabs/utils.ts`
 *   (lines 39, 51, 64, 70, 76).
 *
 * Checked and found to emit no running counters in the compared renders:
 * Button, Switch (without label/supportingText), Checkbox (without label),
 * Badge, Slider (without ariaLabelledBy).
 */
export const stripRunningCounters = (html: string): string =>
  html
    .replace(/\b(card-header-)\d+(-title)\b/g, "$1N$2")
    .replace(/\b(tab(?:panel)?x?-tabs-)\d+(-)/g, "$1N$2");
