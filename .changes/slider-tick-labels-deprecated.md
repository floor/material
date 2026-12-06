Section: Deprecated

**Slider**: `SliderConfig.tickLabels` is deprecated (it had no effect); use `valueFormatter` instead, which formats both the value indicator and `aria-valuetext`, e.g. `valueFormatter: (v) => ({ 0: "Off", 50: "Mid", 100: "Full" }[v] ?? String(v))`.
