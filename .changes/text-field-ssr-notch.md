Section: Fixed

**Text field and select.** Server-rendered outlined `<m-text-field>` and `<m-select>` controls now size their outline notch before client upgrade via a hidden scaled label copy on `.mtrl-text-field__outline-notch[data-label]::before`, so the notch width matches the upgraded element within 0.5 px (resting and floated, LTR and RTL) while keeping transform-only `scale(0.75)` float motion and continuous resting outlines.
