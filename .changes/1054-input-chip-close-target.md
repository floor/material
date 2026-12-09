Section: Changed

**Chips**: The input chip close button now has a 48dp target (M3 "Target size for close icon", min 48dp) on the 32dp row. Because the target overhangs the row by 8dp above and below, rows that contain a removable chip now keep a 16dp row gap so two rows' close targets never overlap; the `--mtrl-chips-row-gap` token still overrides it.
