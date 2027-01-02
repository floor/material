import { followLayoutRules, followPaneWidths } from "../width-sheets";
import type { RegionsFrame, WidthsFrame } from "./frame";

export function withWidths<Name extends string>(frame: RegionsFrame<Name>): WidthsFrame<Name> {
  const { root, state, widths } = frame;
  // The rules need a root before the controller starts observing it.
  if (frame.rules || (frame.geometry.preset && frame.geometry.resize && widths)) frame.options.container?.append(root);
  const attachWidthRules = () => {
    result.widthAttachment?.destroy();
    const { geometry, rules } = frame;
    const legacy = geometry.preset && geometry.resize ? widths : undefined;
    result.widthAttachment = rules ? followLayoutRules(root, state, rules)
      : legacy ? followPaneWidths(root, state, legacy, geometry.breakpoints) : undefined;
  };
  const result: WidthsFrame<Name> = Object.assign(frame, { widthAttachment: undefined, attachWidthRules });
  attachWidthRules();
  return result;
}
