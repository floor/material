export const wholePages = (stops, position, way, travel) => stops.ahead(position, way, travel);
export const nearestToEnd = (stops, position, way, travel) => {
    const end = stops.nearest(position + Math.sign(way) * travel);
    const behind = stops.before(position);
    const next = way < 0 && behind < position ? behind : stops.next(behind, Math.sign(way)) ?? behind;
    return way > 0 ? Math.max(end, next) : Math.min(end, next);
};
export const ahead = wholePages;
