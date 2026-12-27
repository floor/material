// Browser entry for browser-checks/switch-unselected-icon.pw.ts: the switch
// factory, the `<m-switch>` definition and the shadow stylesheet registry, on
// the window so the page can mount both paths and give the element its CSS.
import createSwitch from "../../src/components/switch/index";
import { defineSwitch } from "../../src/elements/switch";
import { registerStyles } from "../../src/elements/styles";

/* eslint-disable @typescript-eslint/no-explicit-any -- the page reads them off the window. */
(window as any).createSwitch = createSwitch;
(window as any).defineSwitch = defineSwitch;
(window as any).registerStyles = registerStyles;
(window as any).ready = true;
