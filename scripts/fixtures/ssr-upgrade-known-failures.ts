type Direction = "ltr" | "rtl";
type Engine = "chromium" | "webkit";

interface KnownUpgradeFailure {
  issue: string;
  mode: "geometry" | "preupgrade";
  component: string;
  name: string;
  samples: readonly `${Direction}/${Engine}`[];
  findings: readonly string[];
}

// Match the complete diagnostic list so new regressions on an already-red
// fixture still fail CI. A passing row must also remove its entry.
export const knownUpgradeFailures: readonly KnownUpgradeFailure[] = [
  { issue: "#935", mode: "geometry", component: "carousel", name: "three items",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "20 boxes missing before (host/shadow/carousel[0]:0)",
      "expected 3 drawn images, got 0",
      "first frame: 5 boxes appeared (host/shadow/carousel[0]:0)",
      "first frame: expected 3 drawn images, got 0",
      "first frame: undrawn text “One”",
      "first frame: undrawn text “Three”",
      "first frame: undrawn text “Two”",
      "no SSR shadow root: m-carousel",
      "undrawn text “One”",
      "undrawn text “Three”",
      "undrawn text “Two”",
    ] },
  { issue: "#915", mode: "geometry", component: "checkbox", name: "indeterminate",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "renderElement threw: Invalid host attribute: indeterminate",
    ] },
  { issue: "#943", mode: "geometry", component: "drawer", name: "open destinations",
    samples: ["rtl/chromium", "rtl/webkit"], findings: [
      "2 parts moved > 0.5 px",
      "first frame: 2 parts moved > 0.5 px",
    ] },
  { issue: "#929", mode: "geometry", component: "fab-menu", name: "expanded actions",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "17 boxes missing before (host/shadow/fab-menu[0]:0)",
      "first frame: 5 boxes appeared (host/shadow/fab-menu[0]:0)",
      "first frame: undrawn text “Forward”",
      "first frame: undrawn text “Reply”",
      "no SSR shadow root: m-fab-menu",
      "undrawn text “Forward”",
      "undrawn text “Reply”",
    ] },
  { issue: "#936", mode: "geometry", component: "loading-indicator", name: "determinate",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "undrawn canvas/SVG frame",
    ] },
  { issue: "#936", mode: "geometry", component: "loading-indicator", name: "indeterminate",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "undrawn canvas/SVG frame",
    ] },
  { issue: "#915", mode: "geometry", component: "menu", name: "nested submenu",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "17 boxes missing before (host/shadow/menu[0]:0)",
      "first frame: undrawn text “Copy”",
      "first frame: undrawn text “Paste”",
      "first frame: undrawn text “Share”",
      "no SSR shadow root: m-menu",
      "undrawn text “Copy”",
      "undrawn text “Paste”",
      "undrawn text “Share”",
    ] },
  { issue: "#915", mode: "geometry", component: "menu", name: "open items",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "12 boxes missing before (host/shadow/menu[0]:0)",
      "first frame: undrawn text “Copy”",
      "first frame: undrawn text “Paste”",
      "undrawn text “Copy”",
      "undrawn text “Paste”",
    ] },
  { issue: "#943", mode: "geometry", component: "navigation-drawer", name: "default",
    samples: ["rtl/chromium", "rtl/webkit"], findings: [
      "2 parts moved > 0.5 px",
      "first frame: 2 parts moved > 0.5 px",
    ] },
  { issue: "#936", mode: "geometry", component: "progress", name: "determinate",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "first frame: undrawn canvas/SVG frame",
      "undrawn canvas/SVG frame",
    ] },
  { issue: "#936", mode: "geometry", component: "progress", name: "indeterminate",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "first frame: undrawn canvas/SVG frame",
      "undrawn canvas/SVG frame",
    ] },
  { issue: "#943", mode: "geometry", component: "scaffold", name: "bar and list-detail panes",
    samples: ["rtl/chromium", "rtl/webkit"], findings: [
      "6 parts moved > 0.5 px",
      "first frame: 6 parts moved > 0.5 px",
    ] },
  { issue: "#943", mode: "geometry", component: "scaffold", name: "list-detail via renderElement",
    samples: ["rtl/chromium", "rtl/webkit"], findings: [
      "6 parts moved > 0.5 px",
      "first frame: 6 parts moved > 0.5 px",
    ] },
  { issue: "#942", mode: "geometry", component: "segmented-button", name: "selected segment",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "renderElement threw: Unknown renderable tag: m-segmented-button",
    ] },
  { issue: "#946", mode: "geometry", component: "select", name: "default",
    samples: ["rtl/chromium", "rtl/webkit"], findings: [
      "4 parts moved > 0.5 px",
    ] },
  { issue: "#947", mode: "geometry", component: "slider", name: "default",
    samples: ["rtl/chromium", "rtl/webkit"], findings: [
      "4 parts moved > 0.5 px",
    ] },
  { issue: "#915", mode: "geometry", component: "split-button", name: "nested submenu",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "1 boxes disappeared (host/#text:0:0)",
      "9 boxes missing before (host/shadow/split-button[0]:0)",
      "first frame: 1 boxes disappeared (host/#text:0:0)",
      "first frame: 9 boxes appeared (host/shadow/split-button[0]:0)",
      "no SSR shadow root: m-split-button",
    ] },
  { issue: "#946", mode: "geometry", component: "text-field", name: "default",
    samples: ["rtl/chromium", "rtl/webkit"], findings: [
      "2 parts moved > 0.5 px",
    ] },
  { issue: "#946", mode: "geometry", component: "text-field", name: "maxlength counter",
    samples: ["rtl/chromium", "rtl/webkit"], findings: [
      "2 parts moved > 0.5 px",
    ] },
  { issue: "#943", mode: "geometry", component: "top-app-bar", name: "slotted actions",
    samples: ["rtl/chromium", "rtl/webkit"], findings: [
      "6 parts moved > 0.5 px",
      "first frame: 6 parts moved > 0.5 px",
    ] },
  { issue: "#949", mode: "preupgrade", component: "app-bar", name: "default",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "1 parts moved > 0.5 px",
      "first frame: 1 parts moved > 0.5 px",
    ] },
  { issue: "#949", mode: "preupgrade", component: "bottom-app-bar", name: "default",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "1 parts moved > 0.5 px",
      "first frame: 1 parts moved > 0.5 px",
    ] },
  { issue: "#950", mode: "preupgrade", component: "scaffold", name: "bar and list-detail panes",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "3 parts moved > 0.5 px",
      "first frame: 3 parts moved > 0.5 px",
    ] },
  { issue: "#934", mode: "preupgrade", component: "select", name: "default",
    samples: ["ltr/webkit", "rtl/webkit"], findings: [
      "2 parts moved > 0.5 px",
      "first frame: 2 parts moved > 0.5 px",
    ] },
  { issue: "#934", mode: "preupgrade", component: "text-field", name: "default",
    samples: ["ltr/webkit", "rtl/webkit"], findings: [
      "3 parts moved > 0.5 px",
      "first frame: 3 parts moved > 0.5 px",
    ] },
  { issue: "#934", mode: "preupgrade", component: "text-field", name: "maxlength counter",
    samples: ["ltr/webkit", "rtl/webkit"], findings: [
      "3 parts moved > 0.5 px",
      "first frame: 3 parts moved > 0.5 px",
    ] },
  { issue: "#949", mode: "preupgrade", component: "top-app-bar", name: "slotted actions",
    samples: ["ltr/chromium", "ltr/webkit", "rtl/chromium", "rtl/webkit"], findings: [
      "1 parts moved > 0.5 px",
      "first frame: 1 parts moved > 0.5 px",
    ] },
];
