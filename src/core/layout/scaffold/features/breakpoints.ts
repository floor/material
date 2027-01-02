import { PREFIX } from "../../../config";
import { profileKey, watchBreakpointProfile, type BreakpointProfile } from "../../breakpoints";
import { readProfileFrom } from "../config";
import { updateGeometryOf } from "../controller";
import { planLayout } from "../geometry";
import { layoutRules } from "../layout-rules";
import { notifyBreakpointProfileChange } from "../profile-events";
import type { BreakpointsFrame, ResizeFrame } from "./frame";

export function withBreakpoints<Name extends string>(frame: ResizeFrame<Name>): BreakpointsFrame<Name> {
  const { root } = frame.parts;
  if (!frame.widthAttachment) frame.options.container?.append(root);

  const refreshBreakpoints = (next?: BreakpointProfile): void => {
    if (frame.destroyed) return;
    const resolved = next ?? (root.isConnected ? readProfileFrom(root) : frame.geometry.breakpoints);
    if (profileKey(resolved) === profileKey(frame.geometry.breakpoints)) return;
    frame.geometry = planLayout(frame.geometry.definition, frame.widths, resolved);
    updateGeometryOf(root, frame.geometry);
    frame.rules = frame.geometry.preset ? undefined : layoutRules(frame.geometry);
    frame.attachWidthRules();
    frame.dragHandle?.syncLayout();
    notifyBreakpointProfileChange(root);
  };
  refreshBreakpoints();
  const stopProfileWatch = watchBreakpointProfile(root, PREFIX, frame.geometry.breakpoints, next => refreshBreakpoints(next));

  return Object.assign(frame, { refreshBreakpoints, stopProfileWatch });
}
