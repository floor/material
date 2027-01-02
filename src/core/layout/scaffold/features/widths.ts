import { followLayoutRules, followPaneWidths } from "../width-sheets";
import type { RegionsFrame, WidthsFrame } from "./frame";

export function withWidths<Name extends string>(frame: RegionsFrame<Name>): WidthsFrame<Name> {
  const { root, state } = frame.parts;
  const { widths } = frame;
  // The rules need a root before the controller starts observing it.
  if (frame.rules || (frame.geometry.preset && frame.geometry.resize && widths)) frame.options.container?.append(root);
  const attachWidthRules = () => {
    frame.widthAttachment?.destroy();
    const { geometry, rules } = frame;
    const legacy = geometry.preset && geometry.resize ? widths : undefined;
    frame.widthAttachment = rules ? followLayoutRules(root, state, rules)
      : legacy ? followPaneWidths(root, state, legacy, geometry.breakpoints) : undefined;
  };
  attachWidthRules();
  return Object.assign(frame, { attachWidthRules });
}
