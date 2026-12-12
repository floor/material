import { CEILING_BLIND_SPOT, CEILING_RULE_TEXT, NOISY_IDLE_ROWS, WARMUP_SETTLED_TEXT } from "./heap-ceiling";

export const HEAP_MARKDOWN = "HEAP.md";
export const HEAP_JSON = "heap-budgets.json";
export const HEAP_CALCULATION = "After warm-up and teardown, collect garbage twice and read the used JavaScript heap through Chromium DevTools Protocol. Mount the idle instances, repeat the collection and reading, and divide the heap increase by the instance count.";
export const HEAP_COMMAND = "bun run build && bun run heap-budgets:check --write";

interface IdleMeasurement {
  bytes: number;
  ceilingBytes: number;
  pass: boolean;
}

export interface HeapBudgetReport {
  version: string;
  measured: { commit: string; date: string };
  method: { browser: string; trials: number; calculation: string; statistic: "median"; command: string };
  components: {
    component: string;
    instances: number;
    factory: IdleMeasurement;
    element: IdleMeasurement;
  }[];
}

export function idleMeasurement(bytes: number, ceilingBytes: number): IdleMeasurement {
  return { bytes, ceilingBytes, pass: bytes <= ceilingBytes };
}

export function formatIdle({ bytes, ceilingBytes }: IdleMeasurement): string {
  return `${bytes.toFixed(1)}/${ceilingBytes}`;
}

export function renderHeapMarkdown(report: HeapBudgetReport): string {
  const { version, measured, method, components } = report;
  const formatCell = (value: IdleMeasurement) => `${formatIdle(value)} (${value.pass ? "pass" : "fail"})`;
  return [
    "# Idle JavaScript heap",
    "",
    `Measured for material ${version} at ${measured.commit} on ${measured.date} (UTC).`,
    "Figures are bytes per idle instance, shown as measured / ceiling.",
    "",
    "| Component | Instances per trial | Factory | Custom element |",
    "| --- | ---: | ---: | ---: |",
    ...components.map(({ component, instances, factory, element }) =>
      `| ${component} | ${instances} | ${formatCell(factory)} | ${formatCell(element)} |`),
    "",
    "## Method",
    "",
    `Headless Chromium (${method.browser}), with ${method.trials} trials for each component and API. The instance count is listed per row.`,
    method.calculation,
    `The table reports the ${method.statistic} of those trials. The pass or fail verdict uses the full-precision median.`,
    CEILING_RULE_TEXT,
    CEILING_BLIND_SPOT,
    `Noisy until the cause is known: ${NOISY_IDLE_ROWS.map((row) => `${row.id} ${row.kind}`).join(", ")}.`,
    WARMUP_SETTLED_TEXT,
    "",
    `Repeat from this release checkout with \`${method.command}\`.`,
    "",
  ].join("\n");
}
