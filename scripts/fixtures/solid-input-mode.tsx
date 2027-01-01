/** @jsxImportSource solid-js */
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { ScrollField } from "../../dist/solid/scroll-field.js";

const values = [1, 2];
const [inputMode, setInputMode] = createSignal<"decimal" | "text" | undefined>("decimal");
render(() => (
  <ScrollField allowTextInput values={values} inputMode={inputMode()} />
), document.getElementById("root")!);

const host = document.querySelector("m-scroll-field")!;
const read = () => ({
  inputmode: host.getAttribute("inputmode"),
  "input-mode": host.getAttribute("input-mode"),
  inner: host.shadowRoot?.querySelector("input")?.getAttribute("inputmode") ?? null,
});
const initial = read();
setInputMode("text");
const updated = read();
setInputMode(undefined);
const removed = read();
Object.assign(window, { inputModeReadings: [initial, updated, removed] });
