/** Keep unsupported values on the original path, including branded HTML. */
export const snapshotIcon = <T>(value: T): T | string => {
  if (!value || typeof value !== "object") return value;
  try {
    const node: object = value;
    if (Reflect.get(node, "nodeType") === 1) {
      const markup = Reflect.get(node, "outerHTML");
      if (typeof markup === "string") return markup;
    }
  } catch {
    // A foreign or unavailable DOM must not break an existing input.
  }
  return value;
};
