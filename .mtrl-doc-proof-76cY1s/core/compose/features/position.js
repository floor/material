export var POSITIONS;
(function (POSITIONS) {
    POSITIONS["LEFT"] = "left";
    POSITIONS["RIGHT"] = "right";
    POSITIONS["TOP"] = "top";
    POSITIONS["BOTTOM"] = "bottom";
    POSITIONS["START"] = "start";
    POSITIONS["END"] = "end";
    POSITIONS["CENTER"] = "center";
})(POSITIONS || (POSITIONS = {}));
export const withPosition = (config) => (component) => {
    if (!config.position || !component.element) {
        return component;
    }
    const normalize = (value) => POSITIONS[value.toUpperCase()] || value;
    const classFor = (value) => `${config.prefix}-${config.componentName}--${value}`;
    let position = normalize(config.position);
    component.element.classList.add(classFor(position));
    const positionManager = {
        setPosition(newPosition) {
            component.element.classList.remove(classFor(position));
            position = normalize(newPosition);
            component.element.classList.add(classFor(position));
            return this;
        },
        getPosition() {
            return position;
        }
    };
    return {
        ...component,
        position: positionManager
    };
};
