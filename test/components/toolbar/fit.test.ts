// test/components/toolbar/fit.test.ts
//
// The toolbar fit calculation as a pure function: item sizes, available
// space, FAB reserve, the More slot, must-stay items, and a docked centred
// bar closing its gaps from 32px to 4px before an action moves.
import { describe, expect, test } from "bun:test";
import { fitToolbar, type ToolbarFitInput } from "../../../src/components/toolbar/fit";

const icons = (count: number, size = 40) => Array.from({ length: count }, () => ({ size }));
const range = (count: number, from = 0) => Array.from({ length: count }, (_, index) => from + index);
const fit = (input: ToolbarFitInput) => fitToolbar(input);

describe("floating fit", () => {
  test("nine actions at 320, 360 and 412 px: 4, 5 and 6 on the bar with the rest in More", () => {
    for (const [available, visible, overflow, size] of [
      [320, 4, 5, 256],
      [360, 5, 4, 308],
      [412, 6, 3, 360],
    ] as const) {
      const result = fit({ variant: "floating", items: icons(9), available });
      expect(result.visible).toEqual(range(visible));
      expect(result.overflow).toEqual(range(overflow, visible));
      expect(result.more).toBe(true);
      expect(result.gap).toBe(4);
      expect(result.size).toBe(size);
      expect(result.fits).toBe(true);
      expect(result.scroll).toBe(false);
    }
  });

  test("nine actions need a 512px pane: 480px pill = 2×8 + 9×48 + 8×4", () => {
    const at512 = fit({ variant: "floating", items: icons(9), available: 512 });
    expect(at512.visible).toEqual(range(9));
    expect(at512.overflow).toEqual([]);
    expect(at512.more).toBe(false);
    expect(at512.gap).toBe(4);
    expect(at512.size).toBe(464); // 2 × 8px padding makes the 480px pill
    expect(at512.size + 2 * 8).toBe(480);
    expect(at512.fits).toBe(true);

    // 511 px: an extra slot frees enough space, so seven plus More fit and
    // eight plus More does not.
    const at511 = fit({ variant: "floating", items: icons(9), available: 511 });
    expect(at511.visible).toEqual(range(7));
    expect(at511.overflow).toEqual([7, 8]);
    expect(at511.more).toBe(true);
    expect(at511.size).toBe(412);
    expect(at511.fits).toBe(true);
  });

  test("spare space does not stretch a floating bar", () => {
    const result = fit({ variant: "floating", items: icons(9), available: 800 });
    expect(result.visible).toEqual(range(9));
    expect(result.gap).toBe(4);
    expect(result.size).toBe(464);
    expect(result.more).toBe(false);
  });

  test("a 30px item takes a 48px slot and a 70px control keeps its width", () => {
    expect(fit({ variant: "floating", items: [{ size: 30 }], available: 96 }).fits).toBe(true);
    expect(fit({ variant: "floating", items: [{ size: 30 }], available: 96 }).size).toBe(48);
    expect(fit({ variant: "floating", items: [{ size: 30 }], available: 95 }).fits).toBe(false);

    const wide = fit({ variant: "floating", items: [{ size: 70 }], available: 118 });
    expect(wide.fits).toBe(true);
    expect(wide.size).toBe(70);
    const oneSlotShort = fit({ variant: "floating", items: [{ size: 70 }], available: 117 });
    expect(oneSlotShort.visible).toEqual([]);
    expect(oneSlotShort.overflow).toEqual([0]);
    expect(oneSlotShort.more).toBe(true);
    expect(oneSlotShort.size).toBe(48);
    expect(oneSlotShort.fits).toBe(true);

    const pair = fit({ variant: "floating", items: [{ size: 30 }, { size: 70 }], available: 170 });
    expect(pair.fits).toBe(true);
    expect(pair.size).toBe(122); // 48 + 70 + 4
    const crowded = fit({ variant: "floating", items: [{ size: 30 }, { size: 70 }], available: 169 });
    expect(crowded.visible).toEqual([0]);
    expect(crowded.overflow).toEqual([1]);
    expect(crowded.more).toBe(true);
    expect(crowded.size).toBe(100); // 48 + 48 (More) + 4
  });

  test("growing restores trailing actions one by one, then all nine at 512 px", () => {
    const cases = [
      [95, 0, 9, true],
      [96, 0, 9, true],
      [147, 0, 9, true],
      [148, 1, 8, true],
      [199, 1, 8, true],
      [200, 2, 7, true],
      [252, 3, 6, true],
      [304, 4, 5, true],
      [356, 5, 4, true],
      [408, 6, 3, true],
      [460, 7, 2, true],
      [511, 7, 2, true],
      [512, 9, 0, false],
    ] as const;
    for (const [available, visible, overflow, more] of cases) {
      const result = fit({ variant: "floating", items: icons(9), available });
      expect(result.visible, `available ${available}`).toEqual(range(visible));
      expect(result.overflow, `available ${available}`).toEqual(range(overflow, visible));
      expect(result.more, `available ${available}`).toBe(more);
    }
    expect(fit({ variant: "floating", items: icons(9), available: 95 }).scroll).toBe(true);
    expect(fit({ variant: "floating", items: icons(9), available: 96 }).scroll).toBe(false);
  });

  test("the FAB reserves its size plus 8px", () => {
    const withFab = fit({ variant: "floating", items: icons(9), available: 464, fab: 56 });
    // 464 - 32 margins - 16 padding - (56 + 8) = 352: five actions plus More.
    expect(withFab.visible).toEqual(range(5));
    expect(withFab.overflow).toEqual(range(4, 5));
    expect(withFab.more).toBe(true);
    expect(withFab.size).toBe(308);
    // Without the 8px gap the budget would be 360, fitting six actions plus More.
    const noFab = fit({ variant: "floating", items: icons(9), available: 464 });
    expect(noFab.visible).toEqual(range(7));
    expect(noFab.overflow).toEqual([7, 8]);
    expect(fit({ variant: "floating", items: icons(9), available: 464, fab: 0 }).visible).toEqual(range(7));
  });

  test("a floating bar ignores arrangement: no gap widening", () => {
    const spread = fit({ variant: "floating", items: icons(9), available: 640 });
    const centered = fit({ variant: "floating", arrangement: "center", items: icons(9), available: 640 });
    expect(centered).toEqual(spread);
    expect(centered.gap).toBe(4);
  });
});

describe("docked fit", () => {
  test("nine actions at 320, 360 and 412 px: 4, 5 and 6 on the bar, in both arrangements", () => {
    for (const arrangement of ["spread", "center"] as const) {
      for (const [available, visible, overflow] of [
        [320, 4, 5],
        [360, 5, 4],
        [412, 6, 3],
      ] as const) {
        const result = fit({ variant: "docked", arrangement, items: icons(9), available });
        expect(result.visible, `${arrangement} ${available}`).toEqual(range(visible));
        expect(result.overflow, `${arrangement} ${available}`).toEqual(range(overflow, visible));
        expect(result.more).toBe(true);
        expect(result.fits).toBe(true);
        expect(result.scroll).toBe(false);
      }
    }
  });

  test("both layouts fit nine from 496px and move all nine with the gap at 4px", () => {
    for (const arrangement of ["spread", "center"] as const) {
      const exact = fit({ variant: "docked", arrangement, items: icons(9), available: 496 });
      expect(exact.visible, arrangement).toEqual(range(9));
      expect(exact.more).toBe(false);
      expect(exact.gap).toBe(4);
      expect(exact.size).toBe(464); // 2×16 + 9×48 + 8×4 = 496
      expect(exact.fits).toBe(true);

      const tight = fit({ variant: "docked", arrangement, items: icons(9), available: 495 });
      expect(tight.visible, arrangement).toEqual(range(7));
      expect(tight.overflow, arrangement).toEqual([7, 8]);
      expect(tight.more).toBe(true);
      expect(tight.fits).toBe(true);
    }
  });

  test("spread distributes spare space evenly: 29.5px gaps at 700px", () => {
    const result = fit({ variant: "docked", arrangement: "spread", items: icons(9), available: 700 });
    expect(result.visible).toEqual(range(9));
    expect(result.gap).toBe(29.5);
    expect(result.size).toBe(668); // 9×48 + 8×29.5
    expect(result.more).toBe(false);
    expect(result.fits).toBe(true);

    const wide = fit({ variant: "docked", arrangement: "spread", items: icons(9), available: 1000 });
    expect(wide.gap).toBe(67); // (968 - 432) / 8
    expect(wide.size).toBe(968);
  });

  test("center keeps 32px gaps at 720px and above, closes them to 4px before moving actions", () => {
    const at720 = fit({ variant: "docked", arrangement: "center", items: icons(9), available: 720 });
    expect(at720.visible).toEqual(range(9));
    expect(at720.gap).toBe(32);
    expect(at720.size).toBe(688); // 9×48 + 8×32 = 720 - 32

    const at719 = fit({ variant: "docked", arrangement: "center", items: icons(9), available: 719 });
    expect(at719.visible).toEqual(range(9));
    expect(at719.gap).toBeCloseTo(31.875);
    expect(at719.size).toBeCloseTo(687);

    const at700 = fit({ variant: "docked", arrangement: "center", items: icons(9), available: 700 });
    expect(at700.visible).toEqual(range(9));
    expect(at700.gap).toBe(29.5);
    expect(at700.size).toBe(668);

    const at600 = fit({ variant: "docked", arrangement: "center", items: icons(9), available: 600 });
    expect(at600.visible).toEqual(range(9));
    expect(at600.gap).toBe(17);
    expect(at600.size).toBe(568);

    const at496 = fit({ variant: "docked", arrangement: "center", items: icons(9), available: 496 });
    expect(at496.visible).toEqual(range(9));
    expect(at496.gap).toBe(4);

    const at1000 = fit({ variant: "docked", arrangement: "center", items: icons(9), available: 1000 });
    expect(at1000.visible).toEqual(range(9));
    expect(at1000.gap).toBe(32);
    expect(at1000.size).toBe(688);
    expect(at1000.fits).toBe(true);
  });

  test("switching alignment preserves the action count", () => {
    for (const available of [400, 495, 496, 600, 700, 720, 1000]) {
      const spread = fit({ variant: "docked", arrangement: "spread", items: icons(9), available });
      const center = fit({ variant: "docked", arrangement: "center", items: icons(9), available });
      expect(spread.visible, `available ${available}`).toEqual(center.visible);
      expect(spread.overflow, `available ${available}`).toEqual(center.overflow);
      expect(spread.more, `available ${available}`).toBe(center.more);
    }
    // At 495px both move the same trailing two: seven actions plus More.
    const spread = fit({ variant: "docked", arrangement: "spread", items: icons(9), available: 495 });
    const center = fit({ variant: "docked", arrangement: "center", items: icons(9), available: 495 });
    expect(spread.visible).toEqual(range(7));
    expect(center.visible).toEqual(range(7));
    expect(spread.gap).toBeCloseTo(79 / 7);
    expect(center.gap).toBeCloseTo(79 / 7);
    expect(spread.size).toBeCloseTo(463);
    expect(center.size).toBeCloseTo(463);
  });

  test("the FAB reserves its size plus 8px before the bar's content", () => {
    // 504 - 32 padding - (56 + 8) = 408: seven slots (360) fit, eight (412) do not.
    const withFab = fit({ variant: "docked", arrangement: "spread", items: icons(9), available: 504, fab: 56 });
    expect(withFab.visible).toEqual(range(6));
    expect(withFab.overflow).toEqual([6, 7, 8]);
    expect(withFab.more).toBe(true);
    expect(withFab.size).toBe(408);
    // Without the FAB all nine fit at 504px.
    const noFab = fit({ variant: "docked", arrangement: "spread", items: icons(9), available: 504 });
    expect(noFab.visible).toEqual(range(9));
    expect(noFab.more).toBe(false);
    expect(noFab.gap).toBe(5);
  });

  test("docked center with a FAB shrinks its gap with the smaller bar budget", () => {
    // 720 - 32 padding - (56 + 8) = 624; (624 - 432) / 8 = 24.
    const result = fit({ variant: "docked", arrangement: "center", items: icons(9), available: 720, fab: 56 });
    expect(result.visible).toEqual(range(9));
    expect(result.gap).toBe(24);
    expect(result.size).toBe(624);
  });
});

describe("items that must stay", () => {
  test("a 120px field stays on the bar and trailing actions move around it in source order", () => {
    const items = [
      { size: 40 },
      { size: 40 },
      { size: 120, mustStay: true },
      { size: 40 },
      { size: 40 },
      { size: 40 },
    ];
    const result = fit({ variant: "floating", items, available: 320 });
    expect(result.visible).toEqual([0, 2]);
    expect(result.overflow).toEqual([1, 3, 4, 5]);
    expect(result.more).toBe(true);
    expect(result.gap).toBe(4);
    expect(result.size).toBe(224); // 48 + 120 + 48 (More) + 2×4
    expect(result.fits).toBe(true);
    expect(result.scroll).toBe(false);
  });

  test("a field too wide with More keeps must-stay items and scrolls the action strip", () => {
    const items = [{ size: 250, mustStay: true }, { size: 40 }, { size: 40 }];
    const result = fit({ variant: "floating", items, available: 320 });
    expect(result.visible).toEqual([0]);
    expect(result.overflow).toEqual([1, 2]);
    expect(result.more).toBe(true);
    expect(result.gap).toBe(4);
    expect(result.size).toBe(302); // 250 + 48 (More) + 4
    expect(result.fits).toBe(false);
    expect(result.scroll).toBe(true);
  });

  test("a crowded 80-action bar keeps the same split", () => {
    const result = fit({ variant: "floating", items: icons(80), available: 320 });
    expect(result.visible).toEqual(range(4));
    expect(result.overflow).toEqual(range(76, 4));
    expect(result.size).toBe(256);
    expect(result.fits).toBe(true);
  });

  test("must-stay items alone that do not fit show no More and scroll", () => {
    const items = [
      { size: 150, mustStay: true },
      { size: 150, mustStay: true },
    ];
    const result = fit({ variant: "floating", items, available: 320 });
    expect(result.visible).toEqual([0, 1]);
    expect(result.overflow).toEqual([]);
    expect(result.more).toBe(false);
    expect(result.gap).toBe(4);
    expect(result.size).toBe(304);
    expect(result.fits).toBe(false);
    expect(result.scroll).toBe(true);
  });
});

describe("controls on movement", () => {
  test("allowOverflow false keeps every item and adds no More, scrolling instead", () => {
    const crowded = fit({ variant: "floating", items: icons(9), available: 320, allowOverflow: false });
    expect(crowded.visible).toEqual(range(9));
    expect(crowded.overflow).toEqual([]);
    expect(crowded.more).toBe(false);
    expect(crowded.gap).toBe(4);
    expect(crowded.size).toBe(464);
    expect(crowded.fits).toBe(false);
    expect(crowded.scroll).toBe(true);

    const roomy = fit({ variant: "floating", items: icons(9), available: 512, allowOverflow: false });
    expect(roomy.visible).toEqual(range(9));
    expect(roomy.more).toBe(false);
    expect(roomy.fits).toBe(true);
    expect(roomy.scroll).toBe(false);
  });

  test("reserveMore false moves trailing actions into a page opener already in the row", () => {
    const items = [...icons(6), { size: 40, mustStay: true }]; // the page's opener is the last slot
    const result = fit({ variant: "floating", items, available: 320, reserveMore: false });
    expect(result.visible).toEqual([0, 1, 2, 3, 6]);
    expect(result.overflow).toEqual([4, 5]);
    expect(result.more).toBe(false); // no second slot is reserved
    expect(result.gap).toBe(4);
    expect(result.size).toBe(256); // 5 slots × 48 + 4 gaps × 4
    expect(result.fits).toBe(true);
  });
});

describe("vertical fit", () => {
  test("uses the height with 24px margins: nine fit from 528px, seven plus More at 527px", () => {
    const at528 = fit({ variant: "floating", orientation: "vertical", items: icons(9), available: 528 });
    expect(at528.visible).toEqual(range(9));
    expect(at528.more).toBe(false);
    expect(at528.gap).toBe(4);
    expect(at528.size).toBe(464); // 528 - 2×24 - 2×8
    expect(at528.fits).toBe(true);

    const at527 = fit({ variant: "floating", orientation: "vertical", items: icons(9), available: 527 });
    expect(at527.visible).toEqual(range(7));
    expect(at527.overflow).toEqual([7, 8]);
    expect(at527.more).toBe(true);
    expect(at527.size).toBe(412);
    expect(at527.fits).toBe(true);
  });

  test("a vertical FAB reserves its height plus 8px", () => {
    // 640 - 48 margins - 16 padding - (56 + 8) = 512, enough for nine slots (464).
    const result = fit({ variant: "floating", orientation: "vertical", items: icons(9), available: 640, fab: 56 });
    expect(result.visible).toEqual(range(9));
    expect(result.gap).toBe(4);
    expect(result.size).toBe(464);
    expect(result.fits).toBe(true);

    const tight = fit({ variant: "floating", orientation: "vertical", items: icons(9), available: 576, fab: 56 });
    // 576 - 48 - 16 - 64 = 448 < 464: seven actions plus More (412).
    expect(tight.visible).toEqual(range(7));
    expect(tight.overflow).toEqual([7, 8]);
    expect(tight.more).toBe(true);
  });

  test("margin 0 for an unplaced floating toolbar uses the containing height only", () => {
    const at480 = fit({ variant: "floating", orientation: "vertical", margin: 0, items: icons(9), available: 480 });
    expect(at480.visible).toEqual(range(9));
    expect(at480.size).toBe(464); // 480 - 0 margins - 16 padding
    expect(at480.fits).toBe(true);
    const at479 = fit({ variant: "floating", orientation: "vertical", margin: 0, items: icons(9), available: 479 });
    expect(at479.visible).toEqual(range(7));
    expect(at479.more).toBe(true);
  });
});
