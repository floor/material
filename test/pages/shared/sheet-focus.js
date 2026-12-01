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
