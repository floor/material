# Carousel engine comparison

From a checkout with development dependencies installed, run:

```sh
bun run test:pages --engine
```

Open the carousel engine URL printed by the server. It builds the checkout if the package is missing. To refresh existing package output, run `bun run build` first.

The **Today’s next** choice uses the checkout's `dist/`. The **Engine prototype** is bundled from this folder, with attribution in [NOTICE-vlist](NOTICE-vlist). It uses the engine's own layout and A/B landings. Reduced motion follows the device setting.

To enable **Throw candidates**, put the candidate's complete build output in `tmp/carousel-engine-builds/throw/` relative to the checkout. Include `tokens/catalogue.json` so the page can display the build commit. That directory is ignored. The test-only A/B/B2/C curves and the multi-browse platform/Compose landing switch require a build that implements them. A checkout without that build still offers today's carousel and the engine.

**Engine, product option** uses the windowed engine from the checkout's `dist/`. It offers all five layouts, 1, 3, 5, 8, 40, 200 or 10,000 items, and **Loop**. The **Hybrid (test only)** choice under **Toward a stop** uses [the release fixture in this folder](release-hybrid.js). The launcher shows the commit recorded in the build catalogue.

Choose settings in the form or copy the current URL. **Compare two** alternates between the last two choices and carries the current slide across builds. Native stages with matching geometry also preserve their scroll offset.
