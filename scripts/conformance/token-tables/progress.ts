import type { ComponentTables } from "../token-tables";

const tokenPrefix = "md.comp.progress-indicator.";

// Approved rows observe the canvas drawing commands as well as the canvas box.
const published: Record<string, string> = {
  "active-indicator.color": "active-colour",
  "active-indicator.shape": "active-shape",
  "track.color": "track-colour",
  "track.shape": "track-shape",
  "stop-indicator.color": "stop-colour",
  "stop-indicator.shape": "stop-shape",
  "linear.height": "height/linear",
  "linear.with-wave.height": "wave-height/linear",
  "linear.active-indicator.thickness": "active-thickness/linear",
  "linear.track.thickness": "track-thickness/linear",
  "linear.stop-indicator.size": "stop-size/linear",
  "linear.stop-indicator.trailing-space": "stop-trailing-space/linear",
  "linear.track-active-indicator-space": "track-gap/linear",
  "linear.active-indicator.wave.amplitude": "wave-amplitude/linear",
  "linear.active-indicator.wave.wavelength": "wave-wavelength/linear",
  "linear.indeterminate.active-indicator.wave.wavelength": "wave-wavelength/linear/indeterminate",
  "circular.size": "height/circular",
  "circular.with-wave.size": "wave-size/circular",
  "circular.active-indicator.thickness": "active-thickness/circular",
  "circular.track.thickness": "track-thickness/circular",
  "circular.track-active-indicator-space": "track-gap/circular",
  "circular.active-indicator.wave.amplitude": "wave-amplitude/circular",
  "circular.active-indicator.wave.wavelength": "wave-wavelength/circular",
  // The unsuffixed tokens are the same 4dp readings as the flat linear rows.
  "active-indicator.thickness": "active-thickness/linear",
  "track.thickness": "track-thickness/linear",
  "stop-indicator.size": "stop-size/linear",
  "active-indicator-track-space": "track-gap/linear",
  "linear.thick.height": "height/linear/thick",
  "linear.thick.with-wave.height": "wave-height/linear/thick",
  "linear.thick.active-indicator.thickness": "active-thickness/linear/thick",
  "linear.thick.track.thickness": "track-thickness/linear/thick",
  "linear.thick.stop-indicator.size": "stop-size/linear/thick",
  "linear.thick.track-active-indicator-space": "track-gap/linear/thick",
  "linear.thick.stop-indicator.trailing-space": "stop-trailing-space/linear/thick",
  "circular.thick.size": "height/circular/thick",
  "circular.thick.active-indicator.thickness": "active-thickness/circular/thick",
  "circular.thick.track.thickness": "track-thickness/circular/thick",
  "circular.thick.track-active-indicator-space": "track-gap/circular/thick",
};

const tables: ComponentTables = {
  parts: { container: "canvas" },
  cases: [],
  approved: Object.fromEntries(Object.entries(published).map(([token, row]) => [
    `${tokenPrefix}${token}`, `progress/${row}`,
  ])),
  manual: [
    { suffix: "thickness", reason: "Stroke thickness is read from the canvas drawing, independently of the canvas box." },
    { suffix: "active-indicator-track-space", reason: "The generic gap lacks a layout. Its measured geometry differs between linear and circular indicators." },
    { suffix: "track-active-indicator-space", reason: "The track gap needs the fixture's endpoint measurement, including cap geometry." },
    { suffix: "stop-indicator.size", reason: "The stop is a painted canvas path with its own diameter reading." },
    { suffix: "stop-indicator.trailing-space", reason: "The stop inset uses the painted stop's bounds and the trailing canvas edge." },
    { suffix: "wave.amplitude", reason: "Amplitude comes from the sampled canvas path." },
    { suffix: "wave.wavelength", reason: "Wavelength comes from adjacent wave crests in the sampled canvas path." },
  ],
};

export default tables;
