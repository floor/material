Section: Added

**Wavy progress reads five custom properties for its wave.** `--mtrl-progress-wave-wavelength`, `--mtrl-progress-wave-indeterminate-wavelength` (linear only), `--mtrl-progress-wave-amplitude`, `--mtrl-progress-wave-speed` (wavelengths per second) and `--mtrl-progress-wave-power` (the shape: lower rounds the crests, 1 is a plain sine). Lengths are in px as drawn. When a property is unset, the indicator keeps its default; the circular defaults still scale with its size. The properties are read on the indicator, once it is in a document, and again when the theme changes.
