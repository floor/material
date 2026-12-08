import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import type { ProbeSnapshot } from "./probe-snapshot-bindings";

type Case = ProbeSnapshot["cases"][number];
type Node = Case["nodes"][number];

const paintStyles = [
  "color", "-webkit-text-fill-color", "background-color", "opacity", "fill", "stroke",
  "font-size", "line-height", "letter-spacing", "font-weight",
  ...["outline", "border-top", "border-right", "border-bottom", "border-left"].flatMap(edge => [edge + "-width", edge + "-style"]),
];

function compactNode(node: Node, properties: ReadonlySet<string>): Node {
  const part = ({ id, parent, parts, selectors, style, paint, ownText, svgCurrentColor, cascade }: Node): Node => ({
    id, parent, parts, selectors, paint, ownText, svgCurrentColor,
    ...(cascade && { cascade }),
    style: Object.fromEntries([...properties].flatMap(property => style[property] === undefined ? [] : [[property, style[property]]])),
  });
  return { ...part(node), pseudos: node.pseudos?.map(part) };
}

/** The dumper emits a header, one case per line, then a completed-page footer. */
export async function readSweepCapture(path: string, requested: ReadonlySet<string>): Promise<ProbeSnapshot> {
  const properties = new Set([...requested, ...paintStyles]);
  const stream = createReadStream(path);
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  let header: Pick<ProbeSnapshot, "schema" | "component" | "engine" | "theme"> | undefined;
  let footer: Pick<ProbeSnapshot, "caseCount" | "complete" | "exit"> | undefined;
  const cases: Case[] = [];
  for await (const line of lines) {
    if (!line) continue;
    if (!header) {
      const casesStart = ',"cases":[';
      if (!line.endsWith(casesStart)) throw new Error("Missing sweep capture header");
      header = JSON.parse(line.slice(0, -casesStart.length) + "}");
    } else if (line.startsWith('],"caseCount":')) {
      footer = JSON.parse("{" + line.slice(2));
    } else if (footer) {
      throw new Error("Unexpected data after sweep capture footer");
    } else {
      const fixture = JSON.parse(line.endsWith(",") ? line.slice(0, -1) : line) as Case;
      cases.push({ ...fixture, nodes: fixture.nodes.map(node => compactNode(node, properties)) });
    }
  }
  if (!header || !footer?.complete || footer.exit !== 0 || !cases.length || footer.caseCount !== cases.length) {
    throw new Error("Sweep capture is incomplete");
  }
  return { ...header, ...footer, cases };
}
