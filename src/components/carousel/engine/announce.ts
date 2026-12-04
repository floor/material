// src/components/carousel/engine/announce.ts
//
// What a screen reader is told of a strip that moves: the slide it came to rest on.

/** Out of sight, and read */
const HIDDEN = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap";

/** A polite live region. It says nothing until it is told to. */
export const createAnnouncer = (root: HTMLElement) => {
  const region = document.createElement("div");
  region.setAttribute("aria-live", "polite");
  region.style.cssText = HIDDEN;
  root.append(region);
  return (text: string): void => {
    if (region.textContent !== text) region.textContent = text;
  };
};
