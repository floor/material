import type { ComponentTables } from "../token-tables";
import { sliderProbeTable } from "../slider-bindings";

/** Sized, discrete and labelled slider cases. Geometry that has no single painted corner stays in the coverage specs. */
const tables: ComponentTables = {
  ...sliderProbeTable,
};

export default tables;
