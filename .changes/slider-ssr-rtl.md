Section: Fixed

**Slider.** Horizontal sliders now place their track segments, stop indicators, inset icon, handles and value indicators with logical `inset-inline-start`, logical corner radii and `margin-inline-start: -7px` handle centring (no `:dir(rtl)` selector, so both `dir="rtl"` and CSS `direction: rtl` stay centred). Server-rendered sliders in RTL pages now match their upgraded geometry within 0.5 px on first frame and settled in Chromium and WebKit, while keyboard and pointer input continue to follow the reading direction.
