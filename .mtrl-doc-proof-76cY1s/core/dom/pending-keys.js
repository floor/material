export const createPendingMenuKeys = (opener, close) => {
    let keys;
    const cancel = (event) => {
        take();
        close(event);
    };
    const outside = (event) => {
        if (!event.composedPath().includes(opener))
            cancel(event);
    };
    const keydown = (event) => {
        if (event.key === "Tab") {
            cancel(event);
            return;
        }
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            cancel(event);
            return;
        }
        const activation = event.key === "Enter" || event.key === " ";
        const typeahead = event.key.length === 1 && event.key !== " " &&
            !event.ctrlKey && !event.metaKey && !event.altKey;
        if (!activation && !typeahead && !/^(Arrow(Down|Up)|Down|Up|Home|End)$/.test(event.key))
            return;
        event.preventDefault();
        event.stopPropagation();
        if (activation && event.repeat)
            return;
        if (keys && keys.length < 32)
            keys.push(event);
    };
    function take() {
        if (!keys)
            return;
        opener.removeEventListener("keydown", keydown);
        opener.removeEventListener("blur", cancel);
        opener.ownerDocument.removeEventListener("pointerdown", outside, true);
        const opening = keys;
        keys = undefined;
        return opening;
    }
    return {
        start() {
            if (keys)
                return;
            keys = [];
            opener.addEventListener("keydown", keydown);
            opener.addEventListener("blur", cancel);
            opener.ownerDocument.addEventListener("pointerdown", outside, true);
        },
        take,
    };
};
