import { expect, test } from "bun:test";
import {
  formatIdle, HEAP_JSON, HEAP_MARKDOWN, idleMeasurement, renderHeapMarkdown, type HeapBudgetReport,
} from "../../scripts/heap-budget-report";

test("the published heap table renders the same readings as the check", async () => {
  const report: HeapBudgetReport = await Bun.file(HEAP_JSON).json();
  const markdown = await Bun.file(HEAP_MARKDOWN).text();
  expect(markdown).toBe(renderHeapMarkdown(report));
  expect(report.version).toMatch(/^\d+\.\d+\.\d+(?:-next\.\d+)?$/);
  expect(report.method.browser).toMatch(/^(?:HeadlessChrome|Chrome|Chromium)\/\d+/);
  expect(report.method.trials).toBe(3);
  expect(report.components.map(row => row.component)).toEqual(["textField", "carousel", "button", "switch", "checkbox"]);
  for (const { factory, element, instances } of report.components) {
    expect(instances).toBeGreaterThan(20);
    for (const reading of [factory, element]) {
      expect(reading).toEqual(idleMeasurement(reading.bytes, reading.ceilingBytes));
      expect(markdown).toContain(`${formatIdle(reading)} (${reading.pass ? "pass" : "fail"})`);
    }
  }
});

test("rounding the printed heap reading does not round its verdict", () => {
  const reading = idleMeasurement(200.01, 200);
  expect(formatIdle(reading)).toBe("200.0/200");
  expect(reading.pass).toBe(false);
  expect(idleMeasurement(200, 200).pass).toBe(true);
});
