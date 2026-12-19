import { PREFIX } from "../core/config";
import { getComponentDefaults } from "../core/config/global";
import { MENU_DEFAULTS } from "../components/menu/constants";
import { escapeAttribute } from "./serialize";

/**
 * Prepare the open surface in the declarative shadow. The real opener belongs
 * to the page, so its geometry is only available to the browser. The temporary
 * part lets a stylesheet in the opener's own tree reference it.
 */
export const renderOpenMenu = (host: HTMLElement, nonce?: string): string => {
  const menu = host.shadowRoot?.querySelector<HTMLElement>(`.${PREFIX}-menu`);
  if (!menu || !host.hasAttribute("open")) return "";

  menu.classList.add(`${PREFIX}-menu--visible`);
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
  const mirror = host.ownerDocument.createElement("style");
  if (nonce) mirror.setAttribute("nonce", nonce);
  // Preserve the host's inherited direction inside the declarative shadow.
  mirror.textContent = `:host(:dir(rtl)) .${PREFIX}-menu{transform-origin:top right}` +
    `:host(:dir(rtl)) .${PREFIX}-menu--position-top{transform-origin:bottom right}` +
    `:host(:dir(rtl)) .${PREFIX}-menu__item--submenu::after{right:auto;left:12px;transform:translateY(-50%) rotate(180deg)}`;
  host.shadowRoot!.append(mirror);

  const id = host.getAttribute("anchor");
  const vertical = side === "top" || side === "bottom";
  if (!id) {
    const top = Math.max(48, gap);
    const cap = `max(100px,calc(100dvh - ${vertical ? gap : top}px - 48px))`;
    menu.style.top = `${top}px`;
    menu.style.left = "16px";
    menu.style.maxHeight = menu.style.maxHeight ? `min(${menu.style.maxHeight},${cap})` : cap;
    return "";
  }
  if (side === "top") menu.classList.add(`${PREFIX}-menu--position-top`);

  // Every interpolated character is hex, including punctuation in IDs.
  const codePoints = Array.from(id, char => char.codePointAt(0)!.toString(16));
  const selector = codePoints.map(point => `\\${point} `).join("");
  const prefix = host.localName.slice(0, -"-menu".length);
  const name = `${prefix}-ssr-menu-${codePoints.join("-")}`;
  const anchorName = `--${prefix}-ssr-menu-${codePoints.join("-")}`;
  menu.setAttribute("part", `${menu.getAttribute("part") ?? ""} ${name}`.trim());
  const part = `${host.localName}::part(${name})`;
  const placement = vertical
    ? (side === "top" ? "top:48px;align-self:end;" : "bottom:48px;align-self:start;") +
      `${side === "top" ? "bottom" : "top"}:max(48px,calc(anchor(${side},0px) + ${gap}px));height:max-content;` +
      (align === "end" ? "right:max(16px,anchor(right,16px));"
        : `left:max(16px,anchor(${align === "start" ? "left" : "center"},16px));${align ? "" : "translate:-50% 0;"}`)
    : `${side === "left" ? "right" : "left"}:max(16px,calc(anchor(${side === "left" ? "left" : "right"},16px) + ${gap}px));` +
      (align === "end" ? "bottom:max(48px,anchor(bottom,48px));"
        : `top:max(48px,anchor(${align === "start" ? "top" : "center"},48px));${align ? "" : "translate:0 -50%;"}`);

  const canFlip = defaults?.autoFlip !== false;
  let fallbacks = canFlip ? "flip-inline" : "none";
  let additional = "";
  if (vertical) {
    // The preferred side is the base style, so it is tried first. A flip is a
    // later fallback: a list that still fits on the preferred side stays there,
    // even when the other side is taller. most-height would sort that taller
    // side first and flip the list. The cap follows the natural flip, so a
    // short list that does not fit never picks up the cap's minimum height.
    const capped = "height:auto;align-self:stretch;max-height:max-content;min-height:100px;";
    const cap = `${anchorName}-cap`;
    const options = (horizontal: [string, string][] = []): string => {
      const sideways = horizontal.map(([rule]) => rule);
      const constrained = sideways.map(rule => `${rule}-cap`);
      for (const [rule, css] of horizontal) {
        additional += `@position-try ${rule}{${css}}@position-try ${rule}-cap{${capped}${css}}`;
      }
      const natural = canFlip ? [...sideways, "flip-block", ...sideways.map(rule => `${rule} flip-block`)] : sideways;
      const limited = [cap, ...constrained];
      return [...natural, ...limited, ...(canFlip ? limited.map(rule => `${rule} flip-block`) : [])].join(",");
    };
    additional = `@position-try ${cap}{${capped}}`;
    const clampCSS = (side: string): string => `left:16px;right:16px;justify-self:unsafe ${side};`;
    if (align) {
      // Only a start-aligned menu beside an RTL opener tests whether it fits
      // between the opener's two edges before aligning to the opposite edge.
      const inset = align === "end" ? "left" : "right";
      const clamp = `${anchorName}-${inset}`;
      const width = menu.style.width ? "" : "width:max-content;";
      const bounded = align === "end" ? "left:16px;justify-self:unsafe right;" : "right:16px;justify-self:unsafe left;";
      additional += `${part}{${width}${bounded}}`;
      fallbacks = options([[clamp, clampCSS(inset)]]);
      if (align === "start") {
        const rtlOpener = `#${selector}:dir(rtl)`;
        const rtlFallbacks = options([
          [`${anchorName}-wide`, "left:16px;justify-self:unsafe right;"],
          [`${anchorName}-left`, clampCSS("left")],
        ]);
        // Chromium applies five position-try fallbacks. The natural tries
        // (wide, flip, wide flip) stay ahead of the caps, so an RTL menu flips
        // above before capping below — matching the client and keeping a short
        // flipped menu at its own height. Both the wide cap and the left-edge
        // cap stay inside the five so long lists away from or at the left edge
        // still reach them; the flipped wide cap is the try that does not fit.
        const first = [
          `${anchorName}-wide`,
          "flip-block",
          `${anchorName}-wide flip-block`,
          `${anchorName}-wide-cap`,
          `${anchorName}-left-cap`,
        ];
        const rank = new Map(first.map((item, index) => [item, index]));
        const ordered = rtlFallbacks.split(",")
          .map((item, index) => ({ item, index }))
          .sort((a, b) => (rank.get(a.item) ?? first.length) - (rank.get(b.item) ?? first.length) || a.index - b.index)
          .map(({ item }) => item)
          .join(",");
        additional += `:has(${rtlOpener}) ${part},${rtlOpener}~${part},${host.localName}:has(~${rtlOpener})::part(${name}){` +
          `right:max(16px,anchor(right,16px));position-try-fallbacks:${ordered}}`;
      }
    } else fallbacks = options();
  }

  const nonceAttr = nonce ? ` nonce="${escapeAttribute(nonce)}"` : "";
  return `<style data-mtrl-ssr-menu${nonceAttr}>#${selector}{anchor-name:${anchorName}}${part}{top:48px;left:16px}` +
    `@supports(position-anchor:--anchor){${part}{inset:auto;position-anchor:${anchorName};` +
    `${placement}position-try-fallbacks:${fallbacks}}${additional}}</style>`;
};
