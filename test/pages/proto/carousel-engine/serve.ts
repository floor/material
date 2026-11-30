// test/pages/proto/carousel-engine/serve.ts
//
// Serves the prototype over the local network: compiles the carousel
// stylesheet from the tree, bundles the page from source on each request, and
// binds 0.0.0.0 so a phone on the same network can open it.
//   bun run test/pages/proto/carousel-engine/serve.ts [--port=4700]
import { resolve } from "node:path";
import * as sass from "sass";
import { imageSvg, plainImageSvg } from "./carousel";
import { execFileSync } from "node:child_process";

const root = resolve(import.meta.dir, "../../../..");
const dir = import.meta.dir;
const port = Number((process.argv.find((argument) => argument.startsWith("--port="))?.split("=")[1]) ?? 4700);

const photos = new Map<string, Uint8Array>();
const commit = (() => { try { return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim(); } catch { return "unknown"; } })();
const page = (file: string): string =>
  Bun.file(resolve(dir, file)).text().then((text) => text.replace("</head>", `<script>window.__COMMIT__ = ${JSON.stringify(commit)};</script></head>`));
const css = sass.compileString('@use "components/carousel"; @use "components/timepicker";', {
  loadPaths: [resolve(root, "src/styles")],
  style: "expanded",
  logger: sass.Logger.silent,
}).css + `
/* The picker's scroll field, from the picker branch's stylesheet, for the
   prototype page: the same geometry and the same touch claim. */
.mtrl-time-picker__scroll-field { position: relative; box-sizing: border-box; overflow: clip;
  width: 96px; height: 220px; --mtrl-time-picker-pitch: 44px; cursor: pointer; }
.mtrl-time-picker__scroll-field[data-dragging] { cursor: grabbing; }
.mtrl-time-picker__scroll-list { position: absolute; inset: 0; overflow: clip;
  touch-action: pan-x pinch-zoom; user-select: none; -webkit-tap-highlight-color: transparent; }
.mtrl-time-picker__scroll-item { position: absolute; inset-inline: 0;
  top: calc(50% - var(--mtrl-time-picker-pitch) / 2); display: flex; align-items: center;
  justify-content: center; height: var(--mtrl-time-picker-pitch);
  transform: translateY(calc(var(--mtrl-time-picker-offset) * var(--mtrl-time-picker-pitch)));
  pointer-events: none; font: 400 36px/1 system-ui, sans-serif; color: #1c1b1f; }
`;

const bundle = async (entry = "page.ts"): Promise<string> => {
  const build = await Bun.build({ entrypoints: [resolve(dir, entry)], target: "browser", minify: false });
  if (!build.success) {
    console.error(build.logs);
    return `console.error(${JSON.stringify(String(build.logs))})`;
  }
  return build.outputs[0]!.text();
};

let js = await bundle();
Bun.serve({
  hostname: "0.0.0.0",
  port,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/proto.js") {
      js = await bundle();
      return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    }
    if (url.pathname === "/phone.js") {
      return new Response(await bundle("phone.ts"), { headers: { "Content-Type": "text/javascript" } });
    }
    if (url.pathname === "/phone") return new Response(await page("phone.html"), { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
    // Photographs for the decode reading: the page generates seeded noisy
    // JPEGs in the browser (the only JPEG encoder in reach), posts them here,
    // and the slides load them back over HTTP with the network emulated.
    if (url.pathname === "/photo" && request.method === "POST") {
      const key = url.searchParams.get("key") ?? "photo";
      photos.set(key, new Uint8Array(await request.arrayBuffer()));
      return new Response("ok");
    }
    const photo = /^\/img\/photo\/([A-Za-z0-9._-]+)\.jpg$/.exec(url.pathname);
    if (photo) {
      const body = photos.get(photo[1]!);
      return body ? new Response(body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } }) : new Response(null, { status: 404 });
    }
    const image = /^\/img\/(\d+)\.svg$/.exec(url.pathname);
    if (image) {
      const plain = url.searchParams.get("plain") === "0";
      return new Response(plain ? plainImageSvg(Number(image[1])) : imageSvg(Number(image[1])), { headers: { "Content-Type": "image/svg+xml" } });
    }
    // A large image, for the decode-during-a-fling reading: 1600x1067 with
    // hundreds of shapes is real rasterising work, where the small slide is not.
    const large = /^\/img\/large\/(\d+)\.svg$/.exec(url.pathname);
    if (large) {
      const index = Number(large[1]);
      const shapes = Array.from({ length: 300 }, (_, at) => {
        const x = (at * 137 + index * 31) % 1560;
        const y = (at * 91 + index * 17) % 1030;
        return `<rect x="${x}" y="${y}" width="120" height="90" fill="hsl(${(at * 7 + index * 11) % 360} 60% 70%)" opacity="0.8"/>`;
      }).join("");
      return new Response(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1067"><rect width="1600" height="1067" fill="#e8def8"/>${shapes}<text x="800" y="560" font-family="sans-serif" font-size="180" text-anchor="middle" fill="#31111d">${String(index + 1)}</text></svg>`,
        { headers: { "Content-Type": "image/svg+xml" } });
    }
    return new Response(await page("index.html"), { headers: { "Content-Type": "text/html" } });
  },
});
console.log(`carousel engine prototype on http://0.0.0.0:${port} (also http://<this machine's address>:${port})`);
