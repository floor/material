import { followLayoutRules, followPaneWidths } from "../width-sheets";
import type { RegionsFrame, WidthsFrame } from "./frame";

export function withWidths<Name extends string>(frame: RegionsFrame<Name>): WidthsFrame<Name> {
  const { root, state } = frame.parts;
  // The profile changes thresholds, not the preset or whether it can resize.
  const legacy = frame.geometry.preset && frame.geometry.resize ? frame.widths : undefined;
  // The rules need a root before the controller starts observing it.
  if (frame.rules || legacy) frame.options.container?.append(root);
  const attachWidthRules = () => {
    frame.widthAttachment?.destroy();
    const { geometry, rules } = frame;
    frame.widthAttachment = rules ? followLayoutRules(root, state, rules)
      : legacy ? followPaneWidths(root, state, legacy, geometry.breakpoints) : undefined;
  };
  attachWidthRules();
  return Object.assign(frame, { attachWidthRules });
}
