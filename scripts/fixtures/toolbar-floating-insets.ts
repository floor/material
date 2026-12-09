// Browser entry for scripts/check-toolbar-floating-insets.ts.
// Registers the shadow sheets, then the element and the factory the check mounts.
import { defineButton } from "../../src/elements/button";
import { defineIconButton } from "../../src/elements/icon-button";
import { registerStyles } from "../../src/elements/styles";
import { defineToolbar } from "../../src/elements/toolbar";
import createToolbar from "../../src/components/toolbar";

const css = await fetch("/shadow.json").then((response) => response.json() as Promise<Record<string, string>>);
registerStyles(css);
defineToolbar();
defineButton();
defineIconButton();

const page = window as unknown as { mtrl: { createToolbar: typeof createToolbar }; __ready?: boolean };
page.mtrl = { createToolbar };
page.__ready = true;
