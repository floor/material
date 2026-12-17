// src/components/carousel/engine/announce.ts
//
// What a screen reader is told of a strip that moves: the slide it came to rest on.

import { createLiveRegion } from "../../../core/dom/live";

/** A polite live region. It says nothing until it is told to. */
export const createAnnouncer = (root: HTMLElement) => {
  const region = createLiveRegion(root, { atomic: false });
  return region.announce;
};
