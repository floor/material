import { scenario } from "./harness.js";
import { createDialog } from "../../../dist/components/dialog/index.js";

/** Compare the keyboard order for closed, open and closing sheets. */
export function mountSheetFocus(body, tag, create) {
  for (const variant of ["standard", "modal"]) {
    for (const api of ["factory", "element"]) {
      const row = document.createElement("div");
      const opener = document.createElement("button");
      opener.textContent = `Open ${variant} ${api} sheet`;
      const next = document.createElement("button");
      next.textContent = `After ${variant} ${api} sheet`;
      const inside = document.createElement("button");
      inside.textContent = "Close sheet";
      let surface;
      let show;
      let close;
      if (api === "factory") {
        const sheet = create({ variant, title: "Keyboard focus", content: inside });
        surface = sheet.element;
        show = () => sheet.expand ? sheet.expand() : sheet.open();
        close = () => sheet.close();
      } else {
        surface = document.createElement(tag);
        surface.setAttribute("headline", "Keyboard focus");
        surface.toggleAttribute("modal", variant === "modal");
        surface.append(inside);
        show = () => surface.expand ? surface.expand() : surface.show();
        close = () => surface.close();
      }
      row.append(opener, surface, next);
      body.append(row);
      opener.addEventListener("click", show);
      inside.addEventListener("click", close);
    }
  }
}

/** Close a sheet while a separate page modal still holds the background. */
export function addSheetDoubleClose(parent, create) {
  scenario(parent, {
    title: "Close a sheet twice under a page dialog",
    lookFor: "Activate Open sheet and dialog, then Close sheet twice. Press Tab and Shift+Tab through the dialog, then dismiss it with Close dialog.",
    expected: "The closed sheet and the Background button stay out of the Tab order while the dialog is open. After Close dialog, Tab reaches Background and skips the sheet.",
    mount: (body) => {
      const open = document.createElement("button");
      open.type = "button";
      open.textContent = "Open sheet and dialog";
      const background = document.createElement("button");
      background.type = "button";
      background.textContent = "Background";
      const control = document.createElement("button");
      control.type = "button";
      control.textContent = "Sheet control";
      const sheet = create({ variant: "standard", title: "Standard sheet", content: control });
      // Leave the dialog's Tab wrapping off so native Tab order shows the inert state.
      const dialog = createDialog({
        layer: "page",
        modal: true,
        trapFocus: false,
        title: "Page dialog",
        content: '<button type="button" data-close-sheet>Close sheet twice</button> <button type="button" data-close-dialog>Close dialog</button>',
      });
      body.append(open, sheet.element, background);
      open.addEventListener("click", () => {
        if (sheet.expand) sheet.expand();
        else sheet.open();
        dialog.open();
      });
      dialog.element.querySelector("[data-close-sheet]").addEventListener("click", () => {
        sheet.close();
        sheet.close();
      });
      dialog.element.querySelector("[data-close-dialog]").addEventListener("click", () => dialog.close());
    },
  });
}
