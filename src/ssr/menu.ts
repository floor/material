import { getComponentDefaults } from "../core/config/global";
import { MENU_DEFAULTS } from "../components/menu/constants";

/**
 * Prepare the open surface in the declarative shadow. The real opener belongs
 * to the page, so its geometry is only available to the browser. The temporary
 * part lets a stylesheet in the opener's own tree reference it.
 */
export const renderOpenMenu = (host: HTMLElement): string => {
  const menu = host.shadowRoot?.querySelector<HTMLElement>(".mtrl-menu");
  if (!menu || !host.hasAttribute("open")) return "";

  menu.classList.add("mtrl-menu--visible");
  menu.removeAttribute("popover");
  menu.setAttribute("aria-hidden", "false");
  menu.style.removeProperty("transform");
  menu.style.removeProperty("opacity");

  const defaults = getComponentDefaults("menu");
  const attr = host.getAttribute("offset");
  const offset = (attr === null ? defaults?.offset : Number(attr)) ?? MENU_DEFAULTS.OFFSET;
  const gap = Number.isFinite(offset) ? offset : MENU_DEFAULTS.OFFSET;
  const position = host.getAttribute("position") || defaults?.position || MENU_DEFAULTS.POSITION;
  const [side, align] = position.split("-");
  const id = host.getAttribute("anchor");
  if (!id) {
    menu.style.top = `${Math.max(48, gap)}px`;
    menu.style.left = "16px";
    return "";
  }

  // Every interpolated character is hex, including punctuation in IDs.
  const codePoints = Array.from(id, char => char.codePointAt(0)!.toString(16));
  const selector = codePoints.map(point => `\\${point} `).join("");
  const name = `mtrl-ssr-menu-${codePoints.join("-")}`;
  menu.setAttribute("part", `${menu.getAttribute("part") ?? ""} ${name}`.trim());
  const part = `${host.localName}::part(${name})`;
  const vertical = side === "top" || side === "bottom";
  const placement = vertical
    ? `${side === "top" ? "bottom" : "top"}:max(48px,calc(anchor(${side},0px) + ${gap}px));` +
      (align === "end" ? "right:max(16px,anchor(right,16px));"
        : `left:max(16px,anchor(${align === "start" ? "left" : "center"},16px));${align ? "" : "translate:-50% 0;"}`)
    : `${side === "left" ? "right" : "left"}:max(16px,calc(anchor(${side === "left" ? "left" : "right"},16px) + ${gap}px));` +
      (align === "end" ? "bottom:max(48px,anchor(bottom,48px));"
        : `top:max(48px,anchor(${align === "start" ? "top" : "center"},48px));${align ? "" : "translate:0 -50%;"}`);

  return `<style data-mtrl-ssr-menu>#${selector}{anchor-name:--${name}}${part}{top:48px;left:16px}` +
    `@supports(position-anchor:--anchor){${part}{inset:auto;position-anchor:--${name};` +
    `${placement}position-try-fallbacks:${vertical ? "flip-block" : "flip-inline"}}}</style>`;
};
