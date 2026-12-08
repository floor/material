const HIDDEN = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap";
export const createAnnouncer = (root) => {
    const region = document.createElement("div");
    region.setAttribute("aria-live", "polite");
    region.style.cssText = HIDDEN;
    root.append(region);
    return (text) => {
        if (region.textContent !== text)
            region.textContent = text;
    };
};
