/** @jsxImportSource solid-js */
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { ScrollField } from "../../dist/solid/scroll-field.js";

const values = [1, 2];
const [inputMode, setInputMode] = createSignal<"decimal" | "text" | undefined>("decimal");
render(() => (
  <ScrollField allowTextInput values={values} inputMode={inputMode()} />
), document.getElementById("root")!);

Object.assign(window, { setInputMode });
