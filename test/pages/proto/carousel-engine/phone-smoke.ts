import { chromium } from "playwright";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.goto("http://127.0.0.1:4701/phone", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(1500);
const box = await page.evaluate(() => { const r = document.getElementById("engine")!.getBoundingClientRect(); return { x: r.x + r.width * 0.6, y: r.y + r.height / 2 }; });
await page.mouse.move(box.x, box.y); await page.mouse.down();
for (let step = 1; step <= 10; step += 1) { await page.mouse.move(box.x - step * 22, box.y); await page.waitForTimeout(8); }
await page.mouse.up(); await page.waitForTimeout(1000);
const readout = await page.evaluate(() => document.getElementById("engine-readout")?.textContent);
await page.screenshot({ path: "/tmp/proto-phone.png" });
console.log(JSON.stringify({ readout, errors }));
await browser.close();
