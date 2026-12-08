export const MIN_VERTICAL_FIT = 100;
export const fitVertically = ({ preferred, height, above, below, minHeight = MIN_VERTICAL_FIT, autoFlip = true, }) => {
    const room = (side) => (side === "top" ? above : below);
    if (height <= room(preferred))
        return { side: preferred, maxHeight: null };
    const side = !autoFlip || above === below
        ? preferred
        : below > above ? "bottom" : "top";
    const available = Math.max(room(side), minHeight);
    return { side, maxHeight: available < height ? available : null };
};
