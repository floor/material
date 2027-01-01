import { hydrate } from "svelte";
import App from "./svelte-app.svelte";

const buttons = ["cbk", "empty-button"].map(id => document.getElementById(id));
hydrate(App, { target: document.getElementById("root") as HTMLElement, recover: false });
if (buttons.some(button => !button || document.getElementById(button.id) !== button)) {
  throw new Error("Hydration replaced an adjacent button");
}
(window as unknown as { hydrated: boolean }).hydrated = true;
