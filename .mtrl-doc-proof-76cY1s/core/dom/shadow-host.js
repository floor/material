export const shadowHost = (root) => Object.prototype.toString.call(root) === "[object ShadowRoot]" ? root.host : null;
