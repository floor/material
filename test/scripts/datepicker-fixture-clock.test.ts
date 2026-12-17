import { describe, expect, test } from "bun:test";
import { datepickerFixtureDates, type DateTuple } from "../../scripts/conformance/datepicker";

const toDate = ([y, m, d]: DateTuple) => new Date(y, m, d);

describe("datepicker conformance fixture date anchoring", () => {
  test("never selects today on 2026-12-10 or 2026-12-03 while keeping a Saturday row-edge range", () => {
    const dec10 = new Date(2026, 11, 10);
    const dec03 = new Date(2026, 11, 3);
    const onDec10 = datepickerFixtureDates(dec10, "day");
    const onDec03 = datepickerFixtureDates(dec03, "day");

    // 2026-12-10 collided with start = firstSaturday(12) - 2 = 10 under the old formula;
    // it must shift to the following Saturday (19) -> [17..21].
    expect(onDec10.start).toEqual([2026, 11, 17]);
    expect(onDec10.end).toEqual([2026, 11, 21]);
    // 2026-12-03 is outside [10..14], so it keeps [10..14].
    expect(onDec03.start).toEqual([2026, 11, 10]);
    expect(onDec03.end).toEqual([2026, 11, 14]);

    for (const [today, dates] of [[dec10, onDec10], [dec03, onDec03]] as const) {
      const start = toDate(dates.start);
      const end = toDate(dates.end);
      const mid = new Date(dates.start[0], dates.start[1], dates.start[2] + 2);
      const min = toDate(dates.min);
      const max = toDate(dates.max);
      expect(today < start || today > end).toBe(true);
      expect(mid.getDay()).toBe(6);
      expect(today >= min && today <= max).toBe(true);
      expect(start >= min && end <= max).toBe(true);
    }
  });

  test("holds all invariants for every day of a regular year (2026) and a leap year (2028)", () => {
    for (const year of [2026, 2028]) {
      for (let month = 0; month < 12; month++) {
        const lastDay = new Date(year, month + 1, 0).getDate();
        for (let day = 1; day <= lastDay; day++) {
          const today = new Date(year, month, day);
          for (const view of ["day", "month", "year"] as const) {
            const dates = datepickerFixtureDates(today, view);
            const start = toDate(dates.start);
            const end = toDate(dates.end);
            const mid = new Date(dates.start[0], dates.start[1], dates.start[2] + 2);
            const min = toDate(dates.min);
            const max = toDate(dates.max);

            // Today is never selected or inside the selected range.
            expect(today < start || today > end).toBe(true);
            // Range is 5 days centered on a Saturday within the current month.
            expect(dates.start[0]).toBe(year);
            expect(dates.start[1]).toBe(month);
            expect(dates.end[0]).toBe(year);
            expect(dates.end[1]).toBe(month);
            expect(dates.end[2] - dates.start[2]).toBe(4);
            expect(mid.getDay()).toBe(6);
            // Today and the range are enabled.
            expect(today >= min && today <= max).toBe(true);
            expect(start >= min && end <= max).toBe(true);
            // In day view, at least one day in the current month is disabled.
            if (view === "day") {
              const firstOfMonth = new Date(year, month, 1);
              const lastOfMonth = new Date(year, month, lastDay);
              expect(firstOfMonth < min || lastOfMonth > max).toBe(true);
            }
          }
        }
      }
    }
  });
});
