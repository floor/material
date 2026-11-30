// A smoke test for the prototype page: loads it, reads the console, throws the
// engine with the mouse, and reports the readout.
import { chromium } from "playwright";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
await page.goto(process.env.PROTO_URL ?? "http://127.0.0.1:4702/", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(2500);
const initial = await page.evaluate(() => ({
  native: document.getElementById("native-readout")?.textContent,
  engine: document.getElementById("engine-readout")?.textContent,
  engineSlides: document.querySelectorAll("#engine > div > div").length,
  showAll: document.querySelectorAll("#show-all-list li").length,
}));
await page.screenshot({ path: "/tmp/proto-initial.png", clip: { x: 700, y: 100, width: 700, height: 300 } });
const focal = await page.evaluate(() => {
  const shells = [...document.querySelectorAll("#engine > div > div")] as HTMLElement[];
  const sizes = shells.map((shell) => ({ index: shell.dataset.index, width: Math.round(shell.getBoundingClientRect().width), left: Math.round(shell.getBoundingClientRect().left) }));
  sizes.sort((a, b) => b.width - a.width);
  return sizes.slice(0, 4);
});
console.log(JSON.stringify({ focal }, null, 0));
const box = await page.evaluate(() => {
  const host = document.getElementById("engine")!;
  const rect = host.getBoundingClientRect();
  return { x: rect.x + rect.width * 0.6, y: rect.y + rect.height / 2 };
});
await page.mouse.move(box.x, box.y);
await page.mouse.down();
for (let step = 1; step <= 12; step += 1) { await page.mouse.move(box.x - step * 22, box.y); await page.waitForTimeout(8); }
await page.mouse.up();
await page.waitForTimeout(2500);
const after = await page.evaluate(() => ({
  engine: document.getElementById("engine-readout")?.textContent,
  mounted: document.querySelectorAll("#engine > div > div").length,
}));
await page.check("#loop");
await page.waitForTimeout(400);
await page.screenshot({ path: "/tmp/proto-seam.png", clip: { x: 700, y: 100, width: 700, height: 300 } });
await page.check("#rtl");
await page.waitForTimeout(600);
const rtl = await page.evaluate(() => document.getElementById("engine-readout")?.textContent);
await page.uncheck("#rtl");
await page.waitForTimeout(300);
await page.click("#next");
await page.click("#next");
await page.click("#next");
await page.waitForTimeout(800);
const looped = await page.evaluate(() => document.getElementById("engine-readout")?.textContent);
console.log(JSON.stringify({ initial, after, rtl, looped, errors }, null, 1));
await page.screenshot({ path: "/tmp/proto-first.png", clip: { x: 0, y: 0, width: 1400, height: 760 } });
await browser.close();
