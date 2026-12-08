import { createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { createApp, h, type VNodeProps } from "vue";
import { createComponent, type ComponentProps as SolidComponentProps } from "solid-js";
import { render } from "solid-js/web";
import { mount, unmount } from "svelte";
import { Carousel as ReactCarousel } from "../../dist/react/carousel.js";
import { CarouselItem as ReactItem } from "../../dist/react/carousel-item.js";
import { MCarousel as VueCarousel } from "../../dist/vue/carousel.js";
import { MCarouselItem as VueItem } from "../../dist/vue/carousel-item.js";
import { Carousel as SolidCarousel } from "../../dist/solid/carousel.js";
import { CarouselItem as SolidItem } from "../../dist/solid/carousel-item.js";
import { defineCarousel } from "../../dist/elements/carousel.js";
import CarouselScene from "./carousel-snap-svelte.svelte";

type Surface = "element" | "react" | "vue" | "solid" | "svelte";
interface Settings { snap?: boolean; noSnap?: boolean; loop?: boolean; variant?: string }
interface PlayFixture { mountCarousel: (surface: Surface, settings: Settings) => void }

const target = document.querySelector<HTMLElement>("#mount")!;
const labels = Array.from({ length: 24 }, (_, i) => `Slide ${i + 1}`);
let dispose = () => {};
defineCarousel();

(window as unknown as PlayFixture).mountCarousel = (surface, settings) => {
  dispose();
  switch (surface) {
    case "element": {
      const host = document.createElement("m-carousel");
      host.setAttribute("index", "5");
      if (settings.snap !== undefined) host.setAttribute("snap", String(settings.snap));
      if (settings.variant) host.setAttribute("variant", settings.variant);
      if (settings.noSnap) host.setAttribute("no-snap", "");
      if (settings.loop) host.setAttribute("loop", "");
      for (const name of labels) {
        const child = document.createElement("m-carousel-item");
        child.setAttribute("label", name);
        host.append(child);
      }
      target.append(host);
      dispose = () => host.remove();
      break;
    }
    case "react": {
      const root = createRoot(target);
      const props: ComponentProps<typeof ReactCarousel> = { defaultIndex: 5, ...settings };
      root.render(createElement(ReactCarousel, props, ...labels.map(label => createElement(ReactItem, { key: label, label }))));
      dispose = () => root.unmount();
      break;
    }
    case "vue": {
      const props: VNodeProps & InstanceType<typeof VueCarousel>["$props"] = { index: 5, ...settings };
      const app = createApp(() => h(VueCarousel, props, {
        default: () => labels.map(label => h(VueItem, { key: label, label })),
      }));
      app.mount(target);
      dispose = () => app.unmount();
      break;
    }
    case "solid": {
      const props: SolidComponentProps<typeof SolidCarousel> = {
        index: 5, ...settings,
        get children() { return labels.map(label => createComponent(SolidItem, { label })); },
      };
      dispose = render(() => createComponent(SolidCarousel, props), target);
      break;
    }
    case "svelte": {
      const scene = mount(CarouselScene, { target, props: { settings: { ...settings } } });
      dispose = () => { void unmount(scene); };
      break;
    }
  }
};
