import { expect, test } from "bun:test";
import {
  formatIdle, HEAP_JSON, HEAP_MARKDOWN, idleMeasurement, renderHeapMarkdown, type HeapBudgetReport,
} from "../../scripts/heap-budget-report";

test("the published heap table renders the same readings as the check", async () => {
  const report: HeapBudgetReport = await Bun.file(HEAP_JSON).json();
  const markdown = await Bun.file(HEAP_MARKDOWN).text();
  expect(markdown).toBe(renderHeapMarkdown(report));
  expect(report.version).toMatch(/^\d+\.\d+\.\d+(?:-next\.\d+)?$/);
  expect(report.measured.commit).toMatch(/^[a-f\d]{40}$/);
  expect(new Date(report.measured.date).toISOString().slice(0, 10)).toBe(report.measured.date);
  expect(report.method.browser).toMatch(/^(?:HeadlessChrome|Chrome|Chromium)\/\d+/);
  expect(report.method.trials).toBe(3);
  expect(report.components.map(row => row.component)).toEqual(["textField", "carousel", "button", "switch", "checkbox", "divider", "badge", "iconButton", "fab", "extendedFab", "progress", "loadingIndicator", "slider", "card", "tooltip", "snackbar", "appBar", "bottomAppBar", "toolbar", "search", "splitButton", "radios", "tabs", "chips", "buttonGroup", "list", "menu", "fabMenu", "select", "navigationBar", "navigationRail", "navigationDrawer", "dialog", "bottomSheet", "sideSheet", "datepicker", "timepicker", "scrollField", "segmentedButton"]);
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

const checkLog = process.env.MTRL_HEAP_CHECK_LOG;
test.skipIf(checkLog === undefined)("the generated report matches the same run's console rows", async () => {
  const report: HeapBudgetReport = await Bun.file(HEAP_JSON).json();
  const consoleRows = (await Bun.file(checkLog!).text()).split("\n").filter(line => line.startsWith("[instance]"));
  const reportRows = report.components.map(({ component, instances, factory, element }) =>
    `[instance] ${component.padEnd(10)} n=${String(instances).padStart(4)} fac=${formatIdle(factory)} el=${formatIdle(element)}`);
  expect(consoleRows.map(line => line.split(" facSubΔ=")[0])).toEqual(reportRows);
});
