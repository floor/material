// scripts/check-list-aria-children.ts
// Proves #1189: a plain <m-list> (client-rendered and SSR) and createList /
// withSingleSelectListbox place role="list" / role="listbox" directly on the
// element that owns its role="listitem" / role="option" children, with no
// intermediate role="presentation" wrapper, and expose the expected
// accessibility tree in both Chromium and WebKit.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { renderElement } from "../dist/ssr/index.js";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");

const ssrHtml = renderElement(
  "m-list",
  { selection: "none", "aria-label": "Your lists" },
  "<m-list-item>One</m-list-item><m-list-item>Two</m-list-item><m-list-item>Three</m-list-item>",
);

const pageHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
</head>
<body>
  <section id="ssr">${ssrHtml}</section>
  <section id="client">
    <m-list selection="none" aria-label="Client lists">
      <m-list-item>Alpha</m-list-item>
      <m-list-item>Beta</m-list-item>
      <m-list-item>Gamma</m-list-item>
    </m-list>
  </section>
  <section id="factory-list"></section>
  <section id="factory-listbox"></section>
  <script type="module">
    import { defineList } from "/dist/elements/index.js";
    import createList, { withSingleSelectListbox } from "/dist/components/list/index.js";
    defineList();
    const list = createList({
      ariaLabel: "Factory list",
      trackSelection: false,
      items: [{ headline: "First" }, { headline: "Second" }],
    });
    document.getElementById("factory-list").append(list.element);
    const listbox = withSingleSelectListbox(createList({
      ariaLabel: "Ringtone",
      initialSelection: ["oberon"],
      items: [
        { id: "luna", headline: "Luna" },
        { id: "oberon", headline: "Oberon" },
      ],
    }));
    document.getElementById("factory-listbox").append(listbox.element);
    window.__ready = true;
  </script>
</body>
</html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/") return new Response(pageHtml, { headers: { "content-type": "text/html; charset=utf-8" } });
    const file = resolve(root, `.${path}`);
    if (file.startsWith(`${dist}/`)) return new Response(Bun.file(file));
    return new Response(null, { status: 404 });
  },
});

interface OwnedCheck {
  id: string;
  role: string;
  label: string | null;
  directChildRoles: (string | null)[];
  hasPresentationWrapper: boolean;
}

async function inspectDom(page: Page): Promise<OwnedCheck[]> {
  return page.evaluate(() => {
    const read = (id: string, container: ParentNode, role: string): OwnedCheck => {
      const el = container.querySelector(`[role="${role}"]`);
      if (!el) throw new Error(`${id}: missing [role="${role}"]`);
      const children = Array.from(el.children);
      return {
        id,
        role,
        label: el.getAttribute("aria-label"),
        directChildRoles: children.map((c) => c.getAttribute("role")),
        hasPresentationWrapper: children.some((c) => c.getAttribute("role") === "presentation"),
      };
    };
    const ssrRoot = document.querySelector("#ssr m-list")!.shadowRoot!;
    const clientRoot = document.querySelector("#client m-list")!.shadowRoot!;
    return [
      read("ssr-m-list", ssrRoot, "list"),
      read("client-m-list", clientRoot, "list"),
      read("factory-list", document.getElementById("factory-list")!, "list"),
      read("factory-listbox", document.getElementById("factory-listbox")!, "listbox"),
    ];
  });
}

async function checkEngine(engine: "chromium" | "webkit", failures: string[]) {
  const browser = engine === "chromium" ? await launchChromium() : await webkit.launch();
  try {
    const page = await browser.newPage();
    await page.goto(server.url.href, { waitUntil: "networkidle" });
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);

    const domChecks = await inspectDom(page);
    for (const c of domChecks) {
      const expectedChildRole = c.role === "listbox" ? "option" : "listitem";
      const allDirect = c.directChildRoles.length > 0 && c.directChildRoles.every((r) => r === expectedChildRole);
      const line = `${engine} ${c.id}: role=${c.role} label=${JSON.stringify(c.label)} directChildren=${JSON.stringify(c.directChildRoles)} presentationWrapper=${c.hasPresentationWrapper}`;
      console.log(line);
      if (c.hasPresentationWrapper || !allDirect) {
        failures.push(`${line} (expected every direct child to have role="${expectedChildRole}" with no presentation wrapper)`);
      }
    }

    // Verify accessibility tree in both engines via ariaSnapshot.
    const expectedSnapshots: [string, string[]][] = [
      ["#ssr", ['list "Your lists":', "listitem: One", "listitem: Two", "listitem: Three"]],
      ["#client", ['list "Client lists":', "listitem: Alpha", "listitem: Beta", "listitem: Gamma"]],
      ["#factory-list", ['list "Factory list":', "listitem: First", "listitem: Second"]],
      ["#factory-listbox", ['listbox "Ringtone":', 'option "Luna"', 'option "Oberon" [selected]']],
    ];
    for (const [selector, needles] of expectedSnapshots) {
      const snap = await page.locator(selector).ariaSnapshot();
      for (const needle of needles) {
        if (!snap.includes(needle)) {
          failures.push(`${engine} ${selector} ariaSnapshot missing ${JSON.stringify(needle)}:\n${snap}`);
        }
      }
    }

    // Verify live aria-label update on <m-list> reaches the role="list" element.
    await page.evaluate(() => {
      document.querySelector("#client m-list")!.setAttribute("aria-label", "Renamed lists");
    });
    const renamedSnap = await page.locator("#client").ariaSnapshot();
    if (!renamedSnap.includes('list "Renamed lists":')) {
      failures.push(`${engine} #client renamed ariaSnapshot missing 'list "Renamed lists":':\n${renamedSnap}`);
    }

    // In Chromium, also inspect the full CDP AXTree directly.
    if (engine === "chromium") {
      const cdp = await page.context().newCDPSession(page);
      const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as {
        nodes: Array<{ nodeId: string; ignored?: boolean; role?: { value: string }; name?: { value: string }; childIds?: string[] }>;
      };
      const byId = new Map(nodes.map((n) => [n.nodeId, n]));
      for (const [role, name, childRole, count] of [
        ["list", "Your lists", "listitem", 3],
        ["list", "Renamed lists", "listitem", 3],
        ["list", "Factory list", "listitem", 2],
        ["listbox", "Ringtone", "option", 2],
      ] as const) {
        const node = nodes.find((n) => !n.ignored && n.role?.value === role && n.name?.value === name);
        if (!node) {
          failures.push(`chromium AXTree missing ${role} "${name}"`);
          continue;
        }
        const childRoles = (node.childIds ?? []).map((id) => byId.get(id)?.role?.value);
        if (childRoles.length !== count || !childRoles.every((r) => r === childRole)) {
          failures.push(`chromium AXTree ${role} "${name}" childRoles=${JSON.stringify(childRoles)}, expected ${count}x ${childRole}`);
        }
      }
    }
  } finally {
    await browser.close();
  }
}

try {
  const failures: string[] = [];
  await checkEngine("chromium", failures);
  await checkEngine("webkit", failures);
  assert.equal(failures.length, 0, failures.join("\n"));
} finally {
  server.stop(true);
}
console.log("List ARIA owned children passed in Chromium and WebKit (SSR, client, factory, listbox).");
