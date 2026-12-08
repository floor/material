// scripts/zoom-shadow-entry.ts
// The browser entry check-zoom-shadow.ts bundles: the factory creators and
// the element definitions a page needs to mount a menu, a tooltip and a
// carousel, plus the shadow stylesheet registry the elements adopt.
import { createButton } from "../src/components/button/index";
import { createMenu } from "../src/components/menu/index";
import { createTooltip } from "../src/components/tooltip/index";
import { createCarousel } from "../src/components/carousel/index";
import { defineMenu } from "../src/elements/menu";
import { defineTooltip } from "../src/elements/tooltip";
import { defineCarousel } from "../src/elements/carousel";
import { registerStyles } from "../src/elements/styles";
import { effectiveZoom } from "../src/core/dom/zoom";

/* eslint-disable @typescript-eslint/no-explicit-any -- the page reads the creators off the window. */
const w = window as any;
w.mtrl = { createButton, createMenu, createTooltip, createCarousel };
w.el = { defineMenu, defineTooltip, defineCarousel, registerStyles };
w.effectiveZoom = effectiveZoom;
w.ready = true;
