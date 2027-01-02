"use client";
import * as React from "react";

const missingSlots = new WeakSet<HTMLElement>();

/** Only the Button adapter opts into direct projection. */
export const buttonIcon = {
  take(key: string, value: unknown): React.ReactElement | null | undefined {
    if (key !== "icon") return undefined;
    // Conditional JSX can leave a boolean in plain JavaScript.
    if (typeof value === "boolean") return null;
    if (React.isValidElement<{ slot?: string }>(value)) return React.cloneElement(value, { slot: key });
    return undefined;
  },
  placeholder(glyph: React.ReactElement | null | undefined) {
    return glyph && React.createElement("span", { slot: "icon" });
  },
  check(host: HTMLElement, glyph: React.ReactElement | null | undefined): void {
    if (/*#__PURE__*/ (() => { try { return process.env.NODE_ENV !== "production"; } catch { return false; } })() && process.env.NODE_ENV !== "production") {
      if (!glyph || Array.from(host.children).some(child => child.getAttribute("slot") === "icon")) {
        missingSlots.delete(host);
      } else if (!missingSlots.has(host)) {
        missingSlots.add(host);
        console.warn('[mtrl] Button icon: no direct child with slot="icon" after render. The glyph may enter the label. Forward slot to the root or wrap it in a slotted element.');
      }
    }
  },
};
