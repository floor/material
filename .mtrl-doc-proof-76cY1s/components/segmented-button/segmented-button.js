import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { createEmitter } from "../../core/state/emitter.js";
import { warnUnknownValue } from "../../core/utils/warn.js";
import { SelectionMode, Density } from "./types.js";
import { createBaseConfig, getContainerConfig, toDensity, densityValue } from "./config.js";
import { createSegment } from "./segment.js";
const createSegmentedButton = (config = {}) => {
    const baseConfig = createBaseConfig(config);
    const mode = baseConfig.mode === SelectionMode.MULTI ? SelectionMode.MULTI : SelectionMode.SINGLE;
    const prefix = baseConfig.prefix;
    const emitter = createEmitter();
    let currentDensity = toDensity(baseConfig.density);
    try {
        const component = pipe(createBase, withEvents(), withElement(getContainerConfig(baseConfig)), withLifecycle())(baseConfig);
        const applyDensity = (density) => {
            const element = component.element;
            for (const level of [Density.COMFORTABLE, Density.COMPACT]) {
                element.classList.toggle(`${prefix}-segmented-button--density-${level}`, level === density);
            }
            element.setAttribute('data-density', density);
            const steps = densityValue(density);
            if (steps === null)
                element.style.removeProperty(`--${prefix}-density`);
            else
                element.style.setProperty(`--${prefix}-density`, steps);
            currentDensity = density;
        };
        applyDensity(currentDensity);
        const segments = (baseConfig.segments || []).map(segmentConfig => createSegment(segmentConfig, component.element, prefix, baseConfig.disabled, {
            ripple: baseConfig.ripple,
            rippleConfig: baseConfig.rippleConfig
        }));
        const ownDisabled = new Set(segments.filter((_, index) => baseConfig.segments?.[index]?.disabled).map(segment => segment.value));
        if (mode === SelectionMode.SINGLE && !segments.some(s => s.isSelected())) {
            segments.find(s => !s.isDisabled())?.setSelected(true);
        }
        const getSelected = () => segments.filter(segment => segment.isSelected());
        const getSelectedValues = () => getSelected().map(segment => segment.value);
        const findSegmentByValue = (value) => segments.find(segment => segment.value === value);
        const handleSegmentClick = (event) => {
            const clicked = segments.find(s => s.element === event.currentTarget);
            if (!clicked || clicked.isDisabled())
                return;
            const oldValue = getSelectedValues();
            if (mode === SelectionMode.SINGLE) {
                segments.forEach(segment => segment.setSelected(segment === clicked));
            }
            else {
                clicked.setSelected(!clicked.isSelected());
            }
            const value = getSelectedValues();
            if (value.length !== oldValue.length || value.some(v => !oldValue.includes(v))) {
                const changeEvent = { selected: getSelected(), value, oldValue };
                emitter.emit('change', changeEvent);
            }
        };
        segments.forEach(segment => {
            segment.element.addEventListener('click', handleSegmentClick);
        });
        const segmentedButton = {
            element: component.element,
            segments,
            getSelected,
            getValue() {
                return getSelectedValues();
            },
            select(value) {
                const segment = findSegmentByValue(value);
                if (!segment) {
                    segments.forEach(s => s.setSelected(false));
                    warnUnknownValue('segmented button', value);
                    return this;
                }
                if (mode === SelectionMode.SINGLE) {
                    segments.forEach(s => s.setSelected(s === segment));
                }
                else {
                    segment.setSelected(true);
                }
                return this;
            },
            deselect(value) {
                const segment = findSegmentByValue(value);
                if (segment && !segment.isDisabled()) {
                    if (mode !== SelectionMode.SINGLE || getSelected().length > 1 || !segment.isSelected()) {
                        segment.setSelected(false);
                    }
                }
                return this;
            },
            enable() {
                component.element.classList.remove(`${prefix}-segmented-button--disabled`);
                segments.forEach(segment => {
                    if (!ownDisabled.has(segment.value))
                        segment.setDisabled(false);
                });
                return this;
            },
            disable() {
                component.element.classList.add(`${prefix}-segmented-button--disabled`);
                segments.forEach(segment => segment.setDisabled(true));
                return this;
            },
            isDisabled() {
                return component.element.classList.contains(`${prefix}-segmented-button--disabled`);
            },
            enableSegment(value) {
                findSegmentByValue(value)?.setDisabled(false);
                ownDisabled.delete(value);
                return this;
            },
            disableSegment(value) {
                const segment = findSegmentByValue(value);
                if (segment) {
                    segment.setDisabled(true);
                    ownDisabled.add(value);
                }
                return this;
            },
            setDensity(density) {
                applyDensity(toDensity(density));
                return this;
            },
            getDensity() {
                return currentDensity;
            },
            on(event, handler) {
                emitter.on(event, handler);
                return this;
            },
            off(event, handler) {
                emitter.off(event, handler);
                return this;
            },
            destroy() {
                segments.forEach(segment => {
                    segment.element.removeEventListener('click', handleSegmentClick);
                    segment.destroy();
                });
                emitter.clear();
                component.lifecycle.destroy();
            }
        };
        if (baseConfig.on?.change)
            segmentedButton.on('change', baseConfig.on.change);
        return segmentedButton;
    }
    catch (error) {
        console.error('Segmented Button creation error:', error);
        throw new Error(`Failed to create segmented button: ${error.message}`);
    }
};
export default createSegmentedButton;
