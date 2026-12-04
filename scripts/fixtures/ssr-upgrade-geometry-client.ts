import { defineAll } from "../../dist/elements/index.js";
import "../../dist/elements/css/index.js";
import "material/elements/css/scaffold";
import "material/elements/css/segmented-button";
import { defineScaffold } from "material/components/scaffold/element";
import { defineSegmentedButton } from "material/components/segmented-button/element";

defineAll();
defineScaffold();
defineSegmentedButton();
const mixed = document.querySelector("#subject > m-checkbox[indeterminate]");
if (mixed) Reflect.set(mixed, "indeterminate", true);

window.dispatchEvent(new Event("geometry-fixture-upgraded"));
