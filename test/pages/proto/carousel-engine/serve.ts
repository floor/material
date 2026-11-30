// test/pages/proto/carousel-engine/serve.ts
//
// Serves the prototype over the local network: compiles the carousel
// stylesheet from the tree, bundles the page from source on each request, and
// binds 0.0.0.0 so a phone on the same network can open it.
//   bun run test/pages/proto/carousel-engine/serve.ts [--port=4700]
import { resolve } from "node:path";
import * as sass from "sass";
import { imageSvg } from "./carousel";

const root = resolve(import.meta.dir, "../../../..");
const dir = import.meta.dir;
const port = Number((process.argv.find((argument) => argument.startsWith("--port="))?.split("=")[1]) ?? 4700);

const css = sass.compileString('@use "components/carousel";', {
  loadPaths: [resolve(root, "src/styles")],
  style: "expanded",
  logger: sass.Logger.silent,
}).css;

const bundle = async (): Promise<string> => {
  const build = await Bun.build({ entrypoints: [resolve(dir, "page.ts")], target: "browser", minify: false });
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
    if (url.pathname === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
    const image = /^\/img\/(\d+)\.svg$/.exec(url.pathname);
    if (image) return new Response(imageSvg(Number(image[1])), { headers: { "Content-Type": "image/svg+xml" } });
    return new Response(Bun.file(resolve(dir, "index.html")), { headers: { "Content-Type": "text/html" } });
  },
});
console.log(`carousel engine prototype on http://0.0.0.0:${port} (also http://<this machine's address>:${port})`);
