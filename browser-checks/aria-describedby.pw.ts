/**
 * Browser accessibility-description check for #1512:
 * Verifies in Chromium and WebKit that switch, dialog, and list add and remove
 * only their own aria-describedby ids while preserving application ids and
 * their order in both the DOM attribute and computed accessible description.
 *
 * Converted from scripts/check-aria-describedby.ts: its loop over Chromium and
 * WebKit is gone, and each project runs the body once. Its build and its
 * server start in `beforeAll`; the server stops in `afterAll`.
 *
 * The closed dialog is described by the application's outside app-note-1 and
 * its Restored body, checked from the DOM attribute ("App note one Restored
 * body"). Just before open(), __openDialog sets its aria-describedby to an
 * inside note (dialog-note) and Restored body, because Chromium leaves an
 * inert element outside an open modal out of the accessibility tree; only the
 * Chromium accessibility assertion after open expects "Dialog note Restored body".
 */
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { rm, writeFile } from "node:fs/promises";
import { engines, test, type Page } from "./fixtures";

const entry = ".tmp-check-aria-describedby.ts";
let js: string;
let server: Server;
let port: number;

test.beforeAll(async () => {
  await writeFile(
    entry,
    `
import { createSwitch } from "./src/components/switch/index.ts";
import { createDialog } from "./src/components/dialog/index.ts";
import { createList, withSingleSelectListbox } from "./src/components/list/index.ts";

const host = document.getElementById("host")!;

const appNote1 = document.createElement("p");
appNote1.id = "app-note-1";
appNote1.textContent = "App note one";
const appNote2 = document.createElement("p");
appNote2.id = "app-note-2";
appNote2.textContent = "App note two";
host.append(appNote1, appNote2);

// 1. Switch
const sw = createSwitch({ label: "Alerts", ariaLabel: "Alerts" });
host.append(sw.element);
sw.input.setAttribute("aria-describedby", "app-note-1 app-note-2");
sw.setSupportingText("Sent daily");
const swDescribed = sw.input.getAttribute("aria-describedby");
const swHelperId = sw.supportingTextElement?.id ?? "";
sw.removeSupportingText();
const swUndescribed = sw.input.getAttribute("aria-describedby");

// 2. Dialog (opened later via window.__openDialog so switch & list stay in AX tree)
const dialog = createDialog({ title: "Confirm", content: "Delete this item?" });
host.append(dialog.element);
const contentId = dialog.getContentElement().id;
dialog.element.setAttribute("aria-describedby", \`app-note-1 \${contentId}\`);
dialog.setContent("Updated body");
const dlgDescribed = dialog.element.getAttribute("aria-describedby");
dialog.setContent("");
const dlgUndescribed = dialog.element.getAttribute("aria-describedby");
dialog.setContent("Restored body");
const dlgRestored = dialog.element.getAttribute("aria-describedby");
// The application's note for the open dialog sits inside it: Chromium leaves
// a describedby target outside an open modal out of the accessibility tree.
const dialogNote = document.createElement("p");
dialogNote.id = "dialog-note";
dialogNote.textContent = "Dialog note";
dialog.element.append(dialogNote);
(window as unknown as Record<string, unknown>).__openDialog = () => {
  dialog.element.setAttribute("aria-describedby", \`dialog-note \${contentId}\`);
  dialog.open();
};

// 3. List (listbox mode with rendered row carrying app aria-describedby)
const list = withSingleSelectListbox(createList({
  trackSelection: true,
  ariaLabel: "Choices",
  items: [{ id: "a", headline: "Alpha", supportingText: "Row details" }],
  renderItem: (item) => {
    const row = document.createElement("div");
    row.setAttribute("aria-describedby", "app-note-1");
    const headline = document.createElement("span");
    headline.className = "mtrl-list__headline";
    headline.id = "mtrl-list-0-headline";
    headline.textContent = item.headline ?? "";
    const supporting = document.createElement("span");
    supporting.className = "mtrl-list__supporting";
    supporting.id = "mtrl-list-0-supporting";
    supporting.textContent = item.supportingText ?? "";
    row.append(headline, supporting);
    return row;
  },
}));
host.append(list.element);
const option = list.element.querySelector<HTMLElement>('[role="option"]')!;
const listDescribed = option.getAttribute("aria-describedby");

(window as unknown as Record<string, unknown>).__result = {
  swHelperId,
  swDescribed,
  swUndescribed,
  contentId,
  dlgDescribed,
  dlgUndescribed,
  dlgRestored,
  listDescribed,
};
`,
  );

  const built = await Bun.build({ entrypoints: [entry], target: "browser" });
  await rm(entry, { force: true });
  if (!built.success) {
    console.error(built.logs);
    throw new Error(String(built.logs));
  }
  js = await built.outputs[0]!.text();

  server = createServer((req, res) => {
    if (req.url === "/app.js") {
      res.writeHead(200, { "content-type": "application/javascript" });
      res.end(js);
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end('<!doctype html><html><body><div id="host"></div><script type="module" src="/app.js"></script></body></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as { port: number }).port;
});

test.afterAll(() => {
  server.close();
});

interface Result {
  swHelperId: string;
  swDescribed: string | null;
  swUndescribed: string | null;
  contentId: string;
  dlgDescribed: string | null;
  dlgUndescribed: string | null;
  dlgRestored: string | null;
  listDescribed: string | null;
}

const resolvedText = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return "";
    return (el.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
      .filter(Boolean)
      .join(" ");
  }, selector);

engines("chromium", "webkit");

test.use({ plainChromium: true });

test("aria-describedby", async ({ page, browserName }) => {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => Boolean((window as unknown as Record<string, unknown>).__result));
  const r = await page.evaluate(() => (window as unknown as Record<string, unknown>).__result as Result);

  assert.ok(r.swHelperId, `${browserName}: switch helper id missing`);
  assert.equal(r.swDescribed, `app-note-1 app-note-2 ${r.swHelperId}`, `${browserName}: switch describe`);
  assert.equal(r.swUndescribed, "app-note-1 app-note-2", `${browserName}: switch undescribe`);
  assert.equal(await resolvedText(page, 'input[type="checkbox"]'), "App note one App note two", `${browserName}: switch resolved description`);

  assert.equal(r.dlgDescribed, `app-note-1 ${r.contentId}`, `${browserName}: dialog describe`);
  assert.equal(r.dlgUndescribed, "app-note-1", `${browserName}: dialog undescribe`);
  assert.equal(r.dlgRestored, `app-note-1 ${r.contentId}`, `${browserName}: dialog restored`);
  assert.equal(await resolvedText(page, ".mtrl-dialog"), "App note one Restored body", `${browserName}: dialog resolved description`);

  assert.equal(r.listDescribed, "app-note-1 mtrl-list-0-supporting", `${browserName}: list describe`);
  assert.equal(await resolvedText(page, '[role="option"]'), "App note one Row details", `${browserName}: list resolved description`);

  if (browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    const getDesc = async (role: string, accName: string) => {
      const { nodes } = await cdp.send("Accessibility.getFullAXTree");
      return nodes.find((n: { role?: { value?: string }; name?: { value?: string }; description?: { value?: string } }) =>
        n.role?.value === role && n.name?.value === accName)?.description?.value ?? "";
    };
    assert.equal(await getDesc("switch", "Alerts"), "App note one App note two", "chromium AX switch description");
    assert.equal(await getDesc("option", "Alpha"), "App note one Row details", "chromium AX option description");
    await page.evaluate(() => ((window as unknown as Record<string, () => void>).__openDialog)());
    await page.waitForFunction(() => document.querySelector(".mtrl-dialog")?.getAttribute("aria-hidden") !== "true");
    assert.equal(await getDesc("alertdialog", "Confirm"), "Dialog note Restored body", "chromium AX dialog description");
  }

  console.log(`check-aria-describedby: ${browserName} pass`);
});
