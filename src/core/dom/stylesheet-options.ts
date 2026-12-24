import { DEFAULT_CLASS_PREFIX, PREFIX } from "../config";

export type StyleOptions = { styles?: "inline" } | { styles: "link"; cssBase: string };

export type ScaffoldStylesheetUrl = (css: string, scope: "page" | "shadow") => string;

/** Validate a snapshot of the stylesheet options and return the link base, if used. */
export function stylesheetBase(styles: unknown, cssBase: unknown, hasCssBase: boolean): string | undefined {
  if (styles !== undefined && styles !== "inline" && styles !== "link") throw new TypeError("Invalid styles mode");
  if (styles !== "link") {
    if (hasCssBase) throw new TypeError("cssBase requires styles: link");
    return undefined;
  }
  if (PREFIX !== DEFAULT_CLASS_PREFIX) {
    throw new TypeError(`styles: "link" serves the default ${DEFAULT_CLASS_PREFIX}- stylesheets; use styles: "inline" with the "${PREFIX}" prefix`);
  }
  // eslint-disable-next-line no-control-regex
  if (typeof cssBase !== "string" || !cssBase || /[\s\u0000-\u001f\u007f\\<>"'?#]/.test(cssBase) || cssBase.startsWith("//") ||
      (/^[^/]*:/.test(cssBase) && !/^https?:\/\/[^/]+/i.test(cssBase))) throw new TypeError("cssBase must be a relative or HTTP(S) URL base");
  if (/^https?:/i.test(cssBase)) {
    const url = new URL(cssBase);
    if (url.username || url.password) throw new TypeError("cssBase must not contain credentials");
  }
  return cssBase.replace(/\/$/, "");
}
