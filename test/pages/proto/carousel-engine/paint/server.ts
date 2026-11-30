import { resolve } from "node:path";
import * as sass from "sass";

const root = resolve(import.meta.dir, "../../../../..");
const css = sass.compileString(
  '@use "components/carousel"; @use "components/timepicker"; @use "components/dialog"; @use "components/bottom-sheet";',
  { loadPaths: [resolve(root, "src/styles")], logger: sass.Logger.silent },
).css;
const build = await Bun.build({ entrypoints: [resolve(import.meta.dir, "fixture.ts")], target: "browser" });
if (!build.success) throw new Error(String(build.logs));
const js = await build.outputs[0].text();
const html = await Bun.file(resolve(import.meta.dir, "fixture.html")).text();
const sizes = ["small", "large"];
const assets = Object.fromEntries(await Promise.all(sizes.map(async size =>
  [size, await Promise.all(Array.from({ length: 24 }, (_, id) =>
    Bun.file(resolve(import.meta.dir, "assets", size, `${id}.jpg`)).bytes()))])));
export const makeServer = () => Bun.serve({
  hostname: "127.0.0.1", port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/fixture.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
    if (url.pathname === "/fixture.css") return new Response(css, { headers: { "content-type": "text/css" } });
    const image = /^\/img\/(\d+)\.svg$/.exec(url.pathname);
    if (image || url.pathname === "/fault/23.jpg") {
      const index = image ? Number(image[1]) : 23;
      const size = request.headers.get("x-probe-size") === "large" ? "large" : "small";
      const body = assets[size][index % 24];
      return new Response(body, { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=600" } });
    }
    return new Response(html, { headers: { "content-type": "text/html" } });
  },
});
