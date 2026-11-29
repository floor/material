// The Solid adapter over the tabs element: the `scrollable` prop, false then
// true then false again. JSX compiled by babel-preset-solid as a Solid app's
// build compiles it. Built against dist/solid.
import { createSignal, onMount } from "solid-js";
import { render } from "solid-js/web";
import { Tab, Tabs } from "../../dist/solid/index.js";

const App = () => {
  const [scrollable, setScrollable] = createSignal(false);
  onMount(() => {
    (window as unknown as { api?: unknown }).api = { setScrollable };
  });
  return (
    <Tabs id="solid-tabs" value="f" scrollable={scrollable()}>
      <Tab value="f">Flights</Tab>
      <Tab value="t">Trips</Tab>
      <Tab value="h">Hotels</Tab>
    </Tabs>
  );
};

render(() => <App />, document.getElementById("root") as HTMLElement);
