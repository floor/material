/** Describe the edge the named surface currently paints. */
export function readOutline(surface) {
  if (!surface?.getClientRects().length) return "closed";
  const { outlineWidth, outlineStyle, outlineColor, outlineOffset } = getComputedStyle(surface);
  const mode = matchMedia("(forced-colors: active)").matches ? "forced colours" : "ordinary colours";
  const edge = getComputedStyle(surface, "::after");
  const readings = [];
  if (edge.borderTopStyle !== "none") readings.push(`edge ${edge.borderTopWidth} ${edge.borderTopStyle} ${edge.borderTopColor}`);
  if (outlineStyle !== "none") readings.push(`outline ${outlineWidth} ${outlineStyle} ${outlineColor} at ${outlineOffset}`);
  return `${readings.join(", ") || "no outline"} (${mode})`;
}
