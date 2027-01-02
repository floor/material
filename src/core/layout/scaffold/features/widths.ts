import { followLayoutRules, followPaneWidths } from "../width-sheets";
import type { RegionsFrame, WidthsFrame } from "./frame";

export function withWidths<Name extends string>(frame: RegionsFrame<Name>): WidthsFrame<Name> {
  const { root, state, widths } = frame;
  const early = !!(frame.rules || (frame.geometry.preset && frame.geometry.resize && widths));
  // The rules need a root before the controller starts observing it.
  if (early) frame.options.container?.append(root);
  const attachWidthRules = () => {
    result.widthAttachment?.destroy();
    const { geometry, rules, breakpoints } = frame;
    const legacy = geometry.preset && geometry.resize ? widths : undefined;
    result.widthAttachment = rules ? followLayoutRules(root, state, rules)
      : legacy ? followPaneWidths(root, state, legacy, breakpoints) : undefined;
  };
  const result: WidthsFrame<Name> = Object.assign(frame, { early, widthAttachment: undefined, attachWidthRules });
  attachWidthRules();
  return result;
}
