import postcss from "postcss";

/** Find :has() inside :host(), without crossing the end of its argument. */
export function hostHasSelector(css: string): string | undefined {
  let invalid: string | undefined;
  postcss.parse(css).walkRules(({ selector }) => {
    let depth = 0;
    // Ignore parentheses in strings and escaped characters.
    const tokens = /\\.|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|:host\(|:has\(|[()]/gi;
    for (const [token] of selector.matchAll(tokens)) {
      if (depth && token.toLowerCase() === ":has(") {
        invalid = selector;
        return false;
      }
      if (token.toLowerCase() === ":host(") depth++;
      else if (depth && token === "(") depth++;
      else if (depth && token === ")") depth--;
    }
  });
  return invalid;
}
