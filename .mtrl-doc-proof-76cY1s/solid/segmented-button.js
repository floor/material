import "material/elements/css/ripple";
import "material/elements/css/segmented-button";
import { segmentedButtonElement, defineSegmentedButton, segmentDeclaration } from "../components/segmented-button/element.js";
import { createComponent, createDeclaration } from "./create.js";
export const SegmentedButton = /*#__PURE__*/ createComponent(segmentedButtonElement.spec, defineSegmentedButton, "SegmentedButton");
export const Segment = /*#__PURE__*/ createDeclaration(segmentDeclaration, "Segment");
