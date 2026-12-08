import "material/elements/css/ripple";
import "material/elements/css/segmented-button";
import { type SegmentedButtonSpec, type SegmentedButtonElement, type SegmentAttributes } from "../components/segmented-button/element.js";
import { type MComponent, type MDeclaration } from "./create.js";
/** @deprecated Use the connected button group (ButtonGroup with kind="connected") instead; segmented buttons are no longer recommended in M3 Expressive. */
export declare const SegmentedButton: MComponent<SegmentedButtonSpec, SegmentedButtonElement>;
/** @deprecated Use ButtonGroupItem in a connected button group (ButtonGroup with kind="connected") instead; segmented buttons are no longer recommended in M3 Expressive. */
export declare const Segment: MDeclaration<SegmentAttributes>;
