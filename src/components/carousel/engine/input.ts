// src/components/carousel/engine/input.ts

/**
 * Whether a control that takes no text still uses the arrows, Home and End
 * itself: a select, a range or a radio button changes its value with them,
 * and a media player with controls seeks.
 */
export const keepsArrows = (element: Element | null): boolean => {
  const name = element?.localName;
  if (name === "select") return true;
  if (name === "input") {
    const type = (element as HTMLInputElement).type;
    return type === "range" || type === "radio";
  }
  return (name === "video" || name === "audio") && (element as Element).hasAttribute("controls");
};
