/** Describe the edge the named surface currently paints. */
export function readOutline(surface) {
  if (!surface?.getClientRects().length) return "closed";
  const { outlineWidth, outlineStyle, outlineColor, outlineOffset } = getComputedStyle(surface);
  const mode = matchMedia("(forced-colors: active)").matches ? "forced colours" : "ordinary colours";
  return outlineStyle === "none"
    ? `no outline (${mode})`
    : `${outlineWidth} ${outlineStyle} ${outlineColor} at ${outlineOffset} (${mode})`;
}
