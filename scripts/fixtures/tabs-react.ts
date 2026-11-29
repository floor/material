// The React adapter over the tabs element: the `scrollable` prop writes the
// attribute as a boolean-value (false -> "false", true -> ""). Browser entry
// of scripts/check-tabs-scrollable.ts, built against dist/react.
import * as React from "react";
import { createRoot } from "react-dom/client";
import { Tab, Tabs } from "../../dist/react/index.js";

const h = React.createElement;

export const App = (): React.ReactElement => {
  const [scrollable, setScrollable] = React.useState(false);
  React.useEffect(() => {
    (window as unknown as { api?: unknown }).api = { setScrollable };
  }, []);
  return h(Tabs, { id: "react-tabs", value: "f", scrollable },
    h(Tab, { value: "f" }, "Flights"),
    h(Tab, { value: "t" }, "Trips"),
    h(Tab, { value: "h" }, "Hotels"));
};

createRoot(document.getElementById("root") as HTMLElement).render(h(App));
