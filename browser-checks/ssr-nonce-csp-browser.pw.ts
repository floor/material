/**
 * Verifies SSR inline styles under a real Content-Security-Policy header
 * (`style-src 'nonce-...'`, no `'unsafe-inline'`) in Chromium:
 * - With matching `nonce`: 0 CSP violations and controls are styled at first paint.
 * - Without `nonce`: CSP blocks the inline shadow `<style>` and reports violations.
 */
/*
 * Converted from scripts/check-ssr-nonce-csp-browser.ts: the theme read, the
 * pages and the server move into beforeAll, and the server stops in afterAll.
 * The script launched Chromium with `chromium.launch()` and opens a context per
 * page, so the test takes `launchBrowser` and keeps its own contexts and close
 * lines.
 */
import { join } from "node:path";
import { renderElement } from "../dist/ssr/index.js";
import { engines, test } from "./fixtures";

const NONCE = "mtrl-csp-test-nonce-2026";
const CSP = `default-src 'self'; style-src 'nonce-${NONCE}'`;

let themeCss: string;
let rootVarsMatch: RegExpMatchArray | null;
let inlineTokens: string;

const renderPage = (withNonce: boolean): string => {
  const opts = withNonce ? { nonce: NONCE } : {};
  const drawer = renderElement("m-drawer", { open: true }, '<m-drawer-item label="Home" href="#"></m-drawer-item>', opts);
  const button = renderElement("m-button", { variant: "filled" }, "Save", opts);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <style nonce="${NONCE}">${inlineTokens}</style>
</head>
<body>
  <main>${drawer}\n${button}</main>
</body>
</html>`;
};

let pages: Record<string, string>;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  themeCss = await Bun.file(join(process.cwd(), "dist/styles.css")).text();
  rootVarsMatch = themeCss.match(/:root\s*\{[^}]+\}/);
  inlineTokens = rootVarsMatch ? rootVarsMatch[0] : "";

  pages = {
    "/with-nonce": renderPage(true),
    "/without-nonce": renderPage(false),
  };

  server = Bun.serve({
    port: 0,
    fetch(req) {
      const pathname = new URL(req.url).pathname;
      const html = pages[pathname];
      if (!html) return new Response("Not found", { status: 404 });
      return new Response(html, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": CSP,
          "cache-control": "no-store",
        },
      });
    },
  });
});

test.afterAll(() => {
  server.stop();
});

engines("chromium");

test("SSR nonce under CSP", async ({ launchBrowser }) => {
  const browser = await launchBrowser();
  try {
    const measure = async (path: string) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      const violations: string[] = [];
      await page.addInitScript(() => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
        document.addEventListener("securitypolicyviolation", (event) => {
          (window as unknown as { __cspViolations: string[] }).__cspViolations.push(event.violatedDirective);
        });
      });
      page.on("console", (msg) => {
        if (msg.type() === "error" && msg.text().includes("Content Security Policy")) {
          violations.push(msg.text());
        }
      });
      await page.goto(`http://127.0.0.1:${server.port}${path}`, { waitUntil: "load" });
      const result = await page.evaluate(() => {
        const btn = document.querySelector("m-button")?.shadowRoot?.querySelector("button");
        const drawer = document.querySelector("m-drawer")?.shadowRoot?.querySelector(".mtrl-drawer");
        return {
          btnHeight: btn ? getComputedStyle(btn).height : null,
          drawerWidth: drawer ? getComputedStyle(drawer).width : null,
          domViolations: (window as unknown as { __cspViolations: string[] }).__cspViolations,
        };
      });
      await context.close();
      return { ...result, consoleViolations: violations.length };
    };

    const withNonce = await measure("/with-nonce");
    const withoutNonce = await measure("/without-nonce");

    console.log("with-nonce:   ", JSON.stringify(withNonce));
    console.log("without-nonce:", JSON.stringify(withoutNonce));

    const elemViolations = (r: { domViolations: string[] }) =>
      r.domViolations.filter((d) => d === "style-src-elem");

    if (elemViolations(withNonce).length !== 0) {
      throw new Error(`Expected 0 style-src-elem CSP violations with nonce, got ${JSON.stringify(withNonce)}`);
    }
    if (withNonce.btnHeight !== "40px" || withNonce.drawerWidth !== "360px") {
      throw new Error(`Expected styled button (40px) and drawer (360px) with nonce, got ${JSON.stringify(withNonce)}`);
    }
    if (elemViolations(withoutNonce).length < 2) {
      throw new Error(`Expected >=2 style-src-elem CSP violations without nonce, got ${JSON.stringify(withoutNonce)}`);
    }
    if (withoutNonce.btnHeight === "40px" || withoutNonce.drawerWidth === "360px") {
      throw new Error(`Expected unstyled controls when CSP blocks inline shadow styles without nonce, got ${JSON.stringify(withoutNonce)}`);
    }

    console.log("check-ssr-nonce-csp-browser: PASS");
  } finally {
    await browser.close();
  }
});
