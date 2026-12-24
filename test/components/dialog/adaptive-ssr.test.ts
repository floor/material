import { expect, test } from "bun:test";

test("the adaptive factories are inert with no window or document", () => {
  const result = Bun.spawnSync([process.execPath, "-e", `
    import assert from "node:assert/strict";
    import { createAdaptiveDialog } from "./src/components/dialog/adaptive";
    import { createAdaptiveSelection } from "./src/components/menu/adaptive";

    assert.equal(typeof window, "undefined");
    assert.equal(typeof document, "undefined");
    const dialog = createAdaptiveDialog({ open: true });
    assert.equal(dialog.element, null);
    assert.equal(dialog.isOpen(), false);
    assert.equal(dialog.open().toggle(true), dialog);
    assert.equal(dialog.getContentElement(), null);
    assert.equal(await dialog.confirm(), false);
    dialog.destroy();

    const opener = new Proxy({}, { get() { throw new Error("opener was accessed"); } });
    const selection = createAdaptiveSelection({
      opener, ariaLabel: "Account", items: [], onSelect() { throw new Error("selection was emitted"); }
    });
    selection.open();
    selection.setValue("account");
    assert.equal(selection.getValue(), undefined);
    selection.close();
    selection.destroy();
  `], { stdout: "pipe", stderr: "pipe" });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
});
