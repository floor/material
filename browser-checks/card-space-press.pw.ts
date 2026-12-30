import { engines, expect, test } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.use({ plainChromium: true });

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
      if (path.startsWith("/dist/")) {
        const file = Bun.file("." + path);
        return await file.exists() ? new Response(file) : new Response(null, { status: 404 });
      }
      return new Response(`<!doctype html><html lang="en" data-theme="baseline">
        <head><link rel="stylesheet" href="/styles.css"></head><body>
        <input aria-label="Outside">
        <script type="module">
          import { createCard } from "/dist/components/card/index.js";
          const card = createCard({ variant: "outlined", clickable: true, promoteChildActions: true });
          card.element.setAttribute("aria-label", "Example card");
          card.element.dataset.clicks = "0";
          card.element.addEventListener("click", event => {
            if (event.target === card.element) card.element.dataset.clicks = String(Number(card.element.dataset.clicks) + 1);
          });
          const child = document.createElement("button");
          child.textContent = "Child action";
          child.dataset.clicks = "0";
          child.addEventListener("click", () => { child.dataset.clicks = String(Number(child.dataset.clicks) + 1); });
          card.element.append(child);
          document.body.append(card.element);
        </script></body></html>`, { headers: { "Content-Type": "text/html" } });
    },
  });
});

test.afterAll(() => { server.stop(true); });

test("clickable card shows Space feedback and clicks once on release", async ({ page }) => {
  await page.goto(server.url.href);
  const card = page.getByRole("button", { name: "Example card" });
  const child = page.getByRole("button", { name: "Child action" });
  const outside = page.getByRole("textbox", { name: "Outside" });
  const outline = () => card.evaluate(element => getComputedStyle(element).borderTopColor);
  const restOutline = await outline();
  await card.focus();
  const focusOutline = await card.evaluate(element => getComputedStyle(element).color);
  expect(focusOutline).not.toBe(restOutline);
  await expect.poll(outline).toBe(focusOutline);

  await page.keyboard.down("Space");
  await expect.poll(outline).toBe(restOutline);
  const rippleLayer = () => card.locator(":scope > .mtrl-ripple").evaluate(element => {
    const layer = getComputedStyle(element, "::before");
    return { content: layer.content, opacity: layer.opacity };
  });
  expect(await rippleLayer()).toEqual({ content: '""', opacity: "0.1" });
  await expect(card).toHaveAttribute("data-clicks", "0");
  await card.dispatchEvent("keydown", { key: " ", repeat: true, bubbles: true, cancelable: true });
  await expect(card).toHaveAttribute("data-clicks", "0");
  await page.keyboard.up("Space");
  await expect(card).toHaveAttribute("data-clicks", "1");
  await expect.poll(outline).toBe(focusOutline);
  expect((await rippleLayer()).content).toBe("none");

  await page.keyboard.down("Space");
  await outside.focus();
  await page.keyboard.up("Space");
  await card.focus();
  await expect.poll(outline).toBe(focusOutline);
  await expect(card).toHaveAttribute("data-clicks", "1");

  await child.focus();
  await page.keyboard.press("Space");
  await expect(child).toHaveAttribute("data-clicks", "1");
  await expect(card).toHaveAttribute("data-clicks", "1");
});
