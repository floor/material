// Loaded only by the packed Vite fixture, never by Bun's unit test runner.
import {
  createButton, createTextField, createSelect, createCheckbox,
  createButtonGroup, createSplitButton, createTabs, createCard, createDialog, createSnackbar,
  createSlider, createSwitch, createTopAppBar, createFab, createFabMenu, createExtendedFab,
  createCarousel, createChips, createDrawer, createBottomAppBar, createBottomSheet, createSideSheet,
  createLoadingIndicator, createRadios, createDatePicker, createTimePicker, createSearch,
  createNavigationBar, createNavigationRail, createList, createToolbar, createTooltip,
  createDivider,
} from "material";

const root = document.querySelector("main")!;
const add = <T extends { element: HTMLElement }>(component: T): T => { root.append(component.element); return component; };
const row = () => { const el = document.createElement("section"); root.append(el); return el; };
const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M11 3h2v8h8v2h-8v8h-2v-8H3v-2h8z"/></svg>';
const params = new URLSearchParams(location.search);
const theme = params.get("theme") ?? "baseline";
const mode = params.get("mode") ?? "light";
document.documentElement.dataset.theme = theme;
document.documentElement.dataset.themeMode = mode;
const cases: Record<string, () => unknown> = {
  button() {
    for (const variant of ["filled", "outlined", "tonal", "text", "elevated"]) {
      const section = row();
      section.append(createButton({ text: variant, variant, icon, ripple: false }).element);
      section.append(createButton({ text: "Disabled", variant, disabled: true }).element);
    }
    const loading = createButton({ text: "Upload", progress: { indeterminate: false, value: 40 } });
    add(loading);
    // Optional on ButtonComponent: present because this button was made with
    // a progress config. Guarded rather than asserted -- the fixture should not
    // out-claim the type.
    return loading.showProgress?.();
  },
  "text-field"() {
    add(createTextField({ label: "Name", value: "Ada", variant: "outlined" }));
    add(createTextField({ label: "Email", value: "invalid", variant: "filled", error: true, supportingText: "Enter an email address" }));
    add(createTextField({ label: "Disabled", disabled: true, value: "Read only" }));
  },
  select() {
    const select = add(createSelect({ label: "Destination", variant: "outlined", options: [
      { id: "paris", text: "Paris" }, { id: "lyon", text: "Lyon" },
    ] }));
    if (params.get("state") === "open") select.open();
    if (params.get("state") === "error") select.setError(true, "Choose a destination");
    (window as any).control = select;
  },
  checkbox() {
    add(createCheckbox({ label: "Unchecked" }));
    add(createCheckbox({ label: "Checked", checked: true }));
    add(createCheckbox({ label: "Mixed", indeterminate: true }));
    add(createCheckbox({ label: "Disabled", disabled: true, checked: true }));
  },
  "button-group"() {
    add(createButtonGroup({ kind: "connected", buttons: [{ text: "Cut" }, { text: "Copy" }, { text: "Paste", disabled: true }] }));
    add(createButtonGroup({ buttons: [{ icon, ariaLabel: "Add" }, { icon, ariaLabel: "More" }] }));
  },
  "split-button"() {
    const split = add(createSplitButton({ text: "Save", items: [{ id: "copy", text: "Save a copy" }, { id: "export", text: "Export" }] }));
    if (params.get("state") === "open") split.trailingElement.click();
  },
  tabs() {
    add(createTabs({ tabs: [{ text: "Overview", value: "overview", badge: "3" }, { text: "Details", value: "details" }] }));
  },
  card() {
    return add(createCard({ content: { text: "A card with a lazy action button." }, buttons: [{ text: "Continue" }] }));
  },
  dialog() {
    const dialog = createDialog({ title: "Save changes?", content: "Your changes will be saved to this project.", buttons: [
      { text: "Cancel", variant: "text" }, { text: "Save", variant: "filled" },
    ], animation: "none" });
    dialog.open();
  },
  snackbar() {
    const snackbar = createSnackbar({ message: "Changes saved", action: "Undo", duration: 0 });
    snackbar.show();
  },
  slider() {
    add(createSlider({ value: 40 }));
    add(createSlider({ value: 30, secondValue: 70 }));
    add(createSlider({ value: 60, disabled: true }));
  },
  switch() {
    add(createSwitch({ label: "Unchecked" }));
    add(createSwitch({ label: "Checked", checked: true }));
    add(createSwitch({ label: "Disabled", disabled: true }));
  },
  "top-app-bar"() {
    add(createTopAppBar({ title: "Settings" }));
  },
  fab() {
    add(createFab({ icon, ariaLabel: "Add" }));
  },
  "fab-menu"() {
    add(createFabMenu({ icon, ariaLabel: "Actions", items: [
      { id: "share", text: "Share", icon }, { id: "link", text: "Copy link", icon },
    ] }));
  },
  "extended-fab"() {
    add(createExtendedFab({ text: "Compose", icon }));
  },
  carousel() {
    const image = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#7D5260"/></svg>');
    add(createCarousel({ slides: [
      { image, alt: "First" }, { image, alt: "Second" }, { image, alt: "Third" },
    ] }));
  },
  chips() {
    add(createChips({ chips: [
      { label: "Assist" }, { label: "Filter", selected: true }, { label: "Disabled", disabled: true },
    ] }));
  },
  drawer() {
    add(createDrawer({ headline: "Mail" }));
  },
  "bottom-app-bar"() {
    add(createBottomAppBar({}));
    add(createBottomAppBar({ hasFab: true }));
  },
  "bottom-sheet"() {
    const sheet = add(createBottomSheet({ title: "Delete forever?", content: "Your file will be gone." }));
    sheet.open();
  },
  "side-sheet"() {
    add(createSideSheet({ title: "Tags", content: "Pick the tags to keep.", open: true }));
  },
  "loading-indicator"() {
    add(createLoadingIndicator({}));
  },
  radios() {
    add(createRadios({ name: "radios", options: [
      { value: "alpha", label: "Alpha" }, { value: "beta", label: "Beta" }, { value: "gamma", label: "Gamma", disabled: true },
    ] }));
  },
  datepicker() {
    add(createDatePicker({}));
  },
  timepicker() {
    add(createTimePicker({}));
  },
  search() {
    add(createSearch({}));
  },
  "navigation-bar"() {
    add(createNavigationBar({ items: [
      { id: "inbox", label: "Inbox", icon, active: true }, { id: "outbox", label: "Outbox", icon },
      { id: "drafts", label: "Drafts", icon, badge: 3 }, { id: "spam", label: "Spam", icon, disabled: true },
    ] }));
  },
  "navigation-rail"() {
    add(createNavigationRail({ items: [
      { id: "inbox", label: "Inbox", icon, active: true }, { id: "outbox", label: "Outbox", icon },
      { id: "drafts", label: "Drafts", icon, badge: true },
    ] }));
  },
  list() {
    add(createList({ items: [
      { text: "One", lines: 2, supportingText: "First row" }, { text: "Two" },
      { kind: "divider" }, { text: "Three", disabled: true },
    ] }));
  },
  toolbar() {
    add(createToolbar({}));
  },
  divider() {
    add(createDivider({}));
    add(createDivider({ insetStart: 16 }));
  },
  tooltip() {
    // A plain button, not an mtrl component: the selective page loads only the
    // tooltip's own sheet, and a styled target would differ from the full page.
    const target = document.createElement("button");
    target.type = "button";
    target.textContent = "Delete";
    target.style.cssText = "margin:32px";
    root.append(target);
    add(createTooltip({ text: "Deletes the file", target, showDelay: 0, visible: true }));
  },
};
try {
  await cases[document.body.dataset.case!]();
  await document.fonts.ready;
  await new Promise(resolve => setTimeout(resolve, 100));
  if (params.get("state") === "open") {
    // Opening positions the menu after 20 ms and focuses it 100 ms later.
    // A fixed 100 ms fixture delay can capture either side of that focus change.
    // A listbox popup never takes focus: it has settled once its combobox
    // points at an option inside it, whether or not the combobox has focus.
    const deadline = performance.now() + 5000;
    while (true) {
      const menu = document.querySelector(".mtrl-menu--visible");
      const active = document.querySelector("[aria-activedescendant]")?.getAttribute("aria-activedescendant");
      if (menu?.contains(document.activeElement)) break;
      if (active && menu?.querySelector(`[id="${active}"]`)) break;
      if (performance.now() > deadline) throw new Error("Open menu did not receive initial focus");
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
  }
  // Let every finite animation end on its own before the screenshot: an open
  // menu is still ~40% into its 250 ms transition when it takes focus.
  // Playwright fast-forwards what is still running, but the two pages compared
  // are captured at slightly different moments, and the band where the
  // menu's shadow meets the buttons did not always rasterize the same
  // (split-button-open, about 2% of full runs). Infinite ones (indeterminate
  // progress) are left to Playwright.
  const running = () => document.getAnimations().filter(
    animation => animation.playState === "running" && animation.effect?.getComputedTiming().endTime !== Infinity);
  await Promise.all(running().map(animation => animation.finished.catch(() => undefined)));
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  if (running().length) throw new Error(`Animations still running at ready: ${running().length}`);
  document.body.dataset.ready = "true";
} catch (error) {
  console.error(error);
  document.body.dataset.error = String(error);
}
