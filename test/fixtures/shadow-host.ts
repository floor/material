import { shadowHost } from "../../src/core/dom/shadow-host";

type Realm = Window & typeof globalThis;

export function checkShadowHosts(view: Realm): number {
  const doc = view.document;
  let checked = 0;
  const check = (root: Node | null | undefined, host: Element | null): void => {
    if (shadowHost(root) !== host) throw new Error("Unexpected host for " + Object.prototype.toString.call(root));
    checked++;
  };

  const host = doc.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  doc.body.append(host);
  const nested = doc.createElement("div");
  root.append(nested);
  check(root, host);
  check(nested.attachShadow({ mode: "closed" }), nested);
  check(nested.getRootNode(), host);
  check(doc, null);
  check(doc.createDocumentFragment(), null);
  check(doc.createElement("template").content, null);
  check(doc.createElement("a"), null);
  check(null, null);
  check(undefined, null);

  const fixture = doc.createElement("form");
  doc.body.append(fixture);
  for (const name of ["host", "nodeType", "defaultView"]) {
    fixture.name = name;
    check(doc, null);
  }
  fixture.remove();

  const frame = doc.createElement("iframe");
  doc.body.append(frame);
  try {
    const frameDoc = frame.contentDocument!;
    const foreign = frameDoc.createElement("div");
    const otherRoot = foreign.attachShadow({ mode: "open" });
    check(otherRoot, foreign);
    doc.body.append(doc.adoptNode(foreign));
    try {
      if (otherRoot.ownerDocument !== doc) throw new Error("Unexpected root document");
      check(otherRoot, foreign);
      check(frameDoc, null);
    } finally {
      foreign.remove();
    }
  } finally {
    frame.remove();
    host.remove();
  }
  return checked;
}
