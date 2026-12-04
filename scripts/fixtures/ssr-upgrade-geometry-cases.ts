import { cases } from "./preupgrade-cases";

export interface GeometryCase {
  element: string;
  name: string;
  html: string;
  anchor?: boolean;
  generalRenderer?: boolean;
  text?: string[];
  images?: number;
  graphic?: "frame" | "mixed checkbox";
}

const icon = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";
const barActions = `<m-icon-button slot="leading" icon="${icon}" aria-label="Menu"></m-icon-button>
<m-icon-button slot="trailing" icon="${icon}" aria-label="Search"></m-icon-button>`;
const menuItems = '<m-menu-item value="copy">Copy</m-menu-item><m-menu-item value="paste">Paste</m-menu-item>';
const submenu = '<m-menu-item value="share" label="Share"><m-menu-item value="email">Email</m-menu-item></m-menu-item>';
const defaults: Record<string, Partial<GeometryCase>> = {
  button: { text: ["Save"] },
  badge: { text: ["3"] },
  "icon-button": { graphic: "frame" },
  fab: { graphic: "frame" },
  "extended-fab": { text: ["Compose"], graphic: "frame" },
  toolbar: { graphic: "frame" },
  switch: { text: ["Wi-Fi"] },
  tabs: { text: ["Flights", "Trips", "Explore"] },
  progress: { name: "determinate", graphic: "frame" },
  "loading-indicator": { name: "indeterminate", graphic: "frame" },
  "fab-menu": {
    name: "expanded actions",
    html: `<m-fab-menu open icon="${icon}" aria-label="Compose"><m-fab-menu-item value="r">Reply</m-fab-menu-item><m-fab-menu-item value="f">Forward</m-fab-menu-item></m-fab-menu>`,
    text: ["Reply", "Forward"],
  },
  checkbox: { text: ["Agree"] },
  "text-field": { text: ["Name"] },
  radios: { text: ["Small", "Medium", "Large"] },
  "navigation-bar": { text: ["Home", "Search", "Library"] },
  "navigation-rail": { text: ["Inbox", "Sent", "Starred"] },
  "navigation-drawer": { text: ["Inbox", "Sent"] },
  drawer: {
    name: "open destinations",
    html: '<m-drawer open value="inbox" aria-label="Mail"><m-drawer-item value="inbox">Inbox</m-drawer-item><m-drawer-item value="sent">Sent</m-drawer-item></m-drawer>',
    text: ["Inbox", "Sent"],
  },
  "top-app-bar": { name: "slotted actions", html: `<m-top-app-bar headline="Inbox">${barActions}</m-top-app-bar>`, text: ["Inbox"] },
  "button-group": { text: ["One", "Two", "Three"] },
  chips: { text: ["Vegetarian", "Gluten free"] },
  list: { text: ["Apple", "Banana", "Cherry"] },
  card: { text: ["Title", "Subhead", "Supporting text for the card."] },
  carousel: {
    name: "three items", images: 3, text: ["One", "Two", "Three"],
    html: `<m-carousel aria-label="Photos" style="height:200px">${["One", "Two", "Three"].map((label) =>
      `<m-carousel-item src="/fixture-image.svg" width="400" height="300" loading="eager" alt="${label}">${label}</m-carousel-item>`,
    ).join("")}</m-carousel>`,
  },
  menu: { name: "open items", html: `<m-menu open anchor="fixture-anchor">${menuItems}</m-menu>`, anchor: true, text: ["Copy", "Paste"] },
  select: { text: ["Pet", "Cat"] },
  "split-button": { text: ["Send"] },
  dialog: { name: "open", html: '<m-dialog open headline="Discard draft?">Your changes will be lost.</m-dialog>', text: ["Discard draft?", "Your changes will be lost."] },
  "bottom-sheet": { name: "open", html: '<m-bottom-sheet open headline="Share"><p>Send this link</p></m-bottom-sheet>', text: ["Share", "Send this link"] },
  "side-sheet": { name: "open", html: '<m-side-sheet open headline="Filters"><p>Filter by category</p></m-side-sheet>', text: ["Filters", "Filter by category"] },
  datepicker: { text: ["Due"] },
  timepicker: {
    name: "inline scroll",
    html: '<m-timepicker inline type="scroll" label="Alarm" value="07:30"></m-timepicker>',
    text: ["07", "30"],
  },
};

export const geometryCases: GeometryCase[] = [
  ...cases.filter(({ variant }) => variant === "default").map(({ element, html }) => ({
    element, name: "default", html, ...defaults[element],
  })),
  {
    element: "menu", name: "nested submenu", anchor: true,
    html: `<m-menu open anchor="fixture-anchor">${menuItems}${submenu}</m-menu>`, text: ["Copy", "Paste", "Share"],
  },
  {
    element: "split-button", name: "nested submenu", text: ["Send"],
    html: `<m-split-button>Send${submenu}</m-split-button>`,
  },
  {
    element: "checkbox", name: "indeterminate", text: ["Select all"], graphic: "mixed checkbox",
    html: '<m-checkbox indeterminate>Select all</m-checkbox>',
  },
  {
    element: "progress", name: "indeterminate", graphic: "frame",
    html: '<m-progress indeterminate aria-label="Uploading"></m-progress>',
  },
  {
    element: "loading-indicator", name: "determinate", graphic: "frame",
    html: '<m-loading-indicator value="0.4" aria-label="Loading"></m-loading-indicator>',
  },
  {
    element: "text-field", name: "maxlength counter", text: ["Name", "3/20"],
    html: '<m-text-field label="Name" value="Ada" maxlength="20"></m-text-field>',
  },
  {
    element: "scaffold", name: "bar and list-detail panes", text: ["Inbox", "Messages", "Selected conversation"],
    html: `<m-scaffold><m-top-app-bar slot="top" headline="Inbox">${barActions}</m-top-app-bar>
      <section slot="list"><h2>Messages</h2><p>Project update</p></section>
      <article slot="detail"><h2>Selected conversation</h2><p>Ready to review.</p></article></m-scaffold>`,
  },
  {
    element: "segmented-button", name: "selected segment", text: ["Day", "Week", "Month"],
    html: '<m-segmented-button value="week" aria-label="Calendar view"><m-segment value="day">Day</m-segment><m-segment value="week">Week</m-segment><m-segment value="month">Month</m-segment></m-segmented-button>',
  },
];

// The opt-in writer and the general SSR registry are separate entry points.
// Exercise the same list-detail layout through both on the SSR path only.
const scaffold = geometryCases.find(({ element }) => element === "scaffold")!;
export const generalScaffoldCase: GeometryCase = {
  ...scaffold,
  name: "list-detail via renderElement",
  generalRenderer: true,
};
