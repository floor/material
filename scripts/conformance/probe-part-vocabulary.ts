const aliases: Readonly<Record<string, string>> = {
  thumb: "handle",
  "thumb-icon": "icon",
  layer: "state-layer",
  label: "label-text",
  text: "label-text",
  "icon-svg": "icon",
  input: "input-text",
  supporting: "supporting-text",
};

/** Canonical names do not attest a declaration, interaction, or paint. */
export function probePartName(part: string, component?: string): string {
  return part.trim().toLowerCase().replace(/[\s_]+/g, "-").split(".")
    .map(name => component === "carousel" && name === "layer" ? name : aliases[name] ?? name).join(".");
}

export function embeddedProbePart(block: string, part: string): string {
  if (block === "snackbar" && part === "text" || block === "text-field" && part === "helper" ||
      block === "search" && part === "suggestion-supporting") return "supporting-text";
  if (block === "timepicker" && part === "input-label") return "label-text";
  if (block === "timepicker" && part === "dial-number") return "clock-dial.label-text";
  return probePartName(part, block);
}


export function composedProbePart(component: string, part: string) {
  if (component === "toolbar" && (part === "fab.container" || part === "fab.icon")) {
    return { base: part.slice(4), hostPart: "fab", hostSelector: ".mtrl-toolbar__fab",
      childSelector: part === "fab.container" ? /^\.mtrl-fab(?=--|[.:[#]|$)/ : /(?:^|\s|>)\.mtrl-fab__icon(?:\b|$)/ };
  }
  if (component === "top-app-bar" && /^search\.(?:container|label-text|input-text)$/.test(part)) {
    return { base: part.slice(7), hostPart: "container", hostSelector: ".mtrl-top-app-bar",
      childSelector: /(?:^|\s|>)\.mtrl-search(?=--|__|[.:[#]|$)/ };
  }
}

/** An existing fixture name can identify the item pseudo independently of paint. */
export function probePseudoParts(
  component: string,
  owner: { id: string; selectors: readonly string[] },
  pseudo: { id: string; parts: readonly string[] },
): readonly string[] {
  return component === "carousel" && owner.selectors.includes(".mtrl-carousel__item") &&
    pseudo.id === `${owner.id}::before` && pseudo.parts.includes("firstLayer") && !pseudo.parts.includes("state-layer")
    ? [...pseudo.parts, "state-layer"] : pseudo.parts;
}
