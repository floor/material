// src/core/layout/scaffold/scaffold.ts
import { pipe } from "../../compose/pipe";
import { createBase, withElement } from "../../compose/component";
import { withLifecycle } from "../../compose/features/lifecycle";
import { createElementConfig } from "../../config/component";
import { type LayoutDefinition, type PresetLayoutDefinition } from "./layouts";
import type {
  ScaffoldComponent, ScaffoldConfig, ScaffoldPane,
} from "./types";

import { prepareScaffold } from "./config";
import { withPanes } from "./features/panes";
import { withPaneBars } from "./features/bars";
import { withRegions } from "./features/regions";
import { withWidths } from "./features/widths";
import { withController } from "./features/control";
import { withResize } from "./features/resize";
import { withBreakpoints } from "./features/breakpoints";
import { withAPI } from "./features/api";

type ExtraFor<Layout> = Layout extends LayoutDefinition
  ? Layout extends PresetLayoutDefinition ? "extra" : never
  : "extra";

/**
 * Creates a scaffold: the frame of a page. It holds bars, rails and panes and
 * arranges them by its own width. The arrangement is the stylesheet's
 * (`material/styles/scaffold`); this factory builds the tree, and the
 * controller keeps the selected pane and asks before it changes it.
 */
export default function createScaffold<
  const Name extends string = ScaffoldPane,
  const Layout extends ScaffoldConfig<Name>["layout"] = ScaffoldConfig<Name>["layout"],
>(config?: ScaffoldConfig<Name, ExtraFor<NoInfer<Layout>>> & { layout?: Layout }): ScaffoldComponent<Name, ExtraFor<Layout>>;
export default function createScaffold<const Name extends string = ScaffoldPane>(config: ScaffoldConfig<Name> = {}): ScaffoldComponent<Name> {
  const layout = prepareScaffold(config);
  const { options } = layout;
  return pipe(
    createBase,
    withElement(createElementConfig(options, { tag: "div" })),
    withLifecycle(),
    withPanes(layout),
    withPaneBars,
    withRegions,
    withWidths,
    withController,
    withResize,
    withBreakpoints,
    withAPI,
  )(options);
}
