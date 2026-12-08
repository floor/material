let policy = null;
export const configureHTML = (next) => {
    policy = next;
};
export const getHTMLPolicy = () => policy;
const isTrustedHTML = (value) => {
    try {
        const types = globalThis.trustedTypes;
        return typeof types?.isHTML === "function" && types.isHTML(value) === true;
    }
    catch {
        return false;
    }
};
export const setHTML = (element, html) => {
    if (html === null || html === undefined || html === "") {
        element.replaceChildren();
        return;
    }
    if (!policy) {
        element.innerHTML = html;
        return;
    }
    const markup = typeof html === "string" || isTrustedHTML(html) ? html : String(html);
    element.innerHTML = (typeof markup === "string" ? policy.sanitize(markup) : markup);
};
