// 验证手账定位、详情回页、跨月往返、卷页曲面和桌面滚轮惯性。
import { describe, expect, it } from "vitest";
import { curlPhase, curlProfile, curlSection } from "./paper-curl";
import {
  adjacentBookPage,
  buildBookMonths,
  monthCalendar,
  monthDateRange,
  monthKeyForRange,
  neighborIndex,
  createWheelTurn,
  entrySheets,
  resolveBookPosition,
  wheelDistance,
  sheetPage,
  shiftMonthKey,
  spreadCount,
  spreadSheets,
  swipeDirection,
  weekdayLabel,
  yearMonthCells,
} from "./journal-book";
import type { EventSummary } from "./types";

function event(id: number, occurredAt: string | null, extra: Partial<EventSummary> = {}): EventSummary {
  return {
    id,
    occurred_at: occurredAt,
    created_at: "2026-01-01T00:00:00Z",
    meeting_session_id: null,
    event_kind: "memory",
    image_count: 0,
    gift_masked: false,
    ...extra,
  } as EventSummary;
}

describe("buildBookMonths", () => {
  it("always has a page for the current month and orders pages old to new", () => {
    const months = buildBookMonths([event(1, "2026-09-10T04:00:00Z"), event(2, "2026-07-02T04:00:00Z")], "2026-11");
    expect(months.map((month) => month.key)).toEqual(["2026-07", "2026-09", "2026-11"]);
    expect(months[2].days).toEqual([]);
  });

  it("orders Shanghai dates and entries within each day from early to late", () => {
    const months = buildBookMonths(
      [
        event(1, "2026-11-02T01:00:00Z"),
        event(2, "2026-11-01T17:30:00Z"),
        event(3, "2026-11-05T03:00:00Z"),
        event(4, "2026-11-02T09:00:00Z"),
      ],
      "2026-11",
    );
    expect(months[0].days.map((day) => day.dateKey)).toEqual(["2026-11-02", "2026-11-05"]);
    expect(months[0].days[0].events.map((item) => item.id)).toEqual([2, 1, 4]);
    expect(months[0].days[0].weekday).toBe("周一");
  });

  it("keeps November and December in chronological order across Shanghai midnight", () => {
    const months = buildBookMonths([
      event(8, "2026-12-04T02:00:00Z"),
      event(5, null, { created_at: "2026-11-30T16:00:00Z" }),
      event(2, "2026-11-30T15:59:59Z"),
      event(3, "2026-11-30T16:00:00Z"),
      event(7, "2026-11-01T04:00:00Z"),
    ], "2026-12");
    expect(months.map(month => entrySheets(month.days).map(sheet => sheet.event.id)))
      .toEqual([[7, 2], [3, 5, 8]]);
  });

  it("falls back to created_at and counts meetings, photos and gifts", () => {
    const months = buildBookMonths(
      [
        event(1, null, { created_at: "2026-10-03T02:00:00Z", meeting_session_id: 9, image_count: 2 }),
        event(2, "2026-10-04T02:00:00Z", { meeting_session_id: 9, event_kind: "gift", image_count: 3, gift_masked: true }),
        event(3, "2026-10-08T02:00:00Z", { meeting_session_id: 11, image_count: 1 }),
      ],
      "2026-10",
    );
    expect(months[0].stats).toEqual({ entries: 3, meetings: 2, photos: 3, gifts: 1 });
  });
});

describe("resolveBookPosition", () => {
  const events = [
    event(3, "2026-12-27T12:00:00Z"),
    event(1, "2026-12-01T04:00:00Z"),
    event(4, "2026-11-30T04:00:00Z"),
    event(2, "2026-12-27T08:00:00Z"),
  ];

  it("opens the latest entry when data arrives without reversing page turns", () => {
    expect(resolveBookPosition(buildBookMonths([], "2026-12"), null, 0)).toEqual({ index: 0, page: 0 });
    const months = buildBookMonths(events, "2026-12");
    const { index, page } = resolveBookPosition(months, null, 0);
    const sheets = entrySheets(months[index].days);
    expect(sheets[page].event.id).toBe(3);
    expect(spreadSheets(sheetPage(page, true)).right).toBe(page);
    expect(adjacentBookPage(months, index, page, false, -1)?.sheetIndex).toBe(1);
    expect(adjacentBookPage(months, index, page, false, 1)).toBeNull();
  });

  it("skips an empty current month by default but honors an explicit month and manual page", () => {
    const months = buildBookMonths(events, "2027-01");
    expect(resolveBookPosition(months, null, 0)).toEqual({ index: 1, page: 2 });
    expect(resolveBookPosition(months, "2025-01", 0)).toEqual({ index: 1, page: 2 });
    expect(resolveBookPosition(months, "2027-01", 0)).toEqual({ index: 2, page: 0 });
    expect(resolveBookPosition(months, "2026-12", 0)).toEqual({ index: 1, page: 0 });
    expect(resolveBookPosition(months, "2026-12", 1)).toEqual({ index: 1, page: 1 });
  });

  it("keeps the latest entry visible on the left of an incomplete spread", () => {
    const months = buildBookMonths(events.slice(1), "2026-12");
    const { page } = resolveBookPosition(months, null, 0);
    expect(page).toBe(1);
    expect(spreadSheets(sheetPage(page, true)).left).toBe(page);
  });

  it("returns to the clicked entry even after earlier entries are added or it moves across months", () => {
    const before = buildBookMonths(events, "2026-12");
    expect(resolveBookPosition(before, "2026-12", 1, 2)).toEqual({ index: 1, page: 1 });
    const after = buildBookMonths([...events, event(9, "2026-12-15T01:00:00Z")], "2026-12");
    expect(resolveBookPosition(after, "2026-12", 1, 2)).toEqual({ index: 1, page: 2 });
    expect(resolveBookPosition(after, "2026-11", 0, 2)).toEqual({ index: 1, page: 2 });
    expect(resolveBookPosition(after, "2026-12", 0)).toEqual({ index: 1, page: 0 });
    expect(resolveBookPosition(after, null, 0)).toEqual({ index: 1, page: 3 });
  });

  it("clamps the old page after deletion without jumping to a newer month", () => {
    const months = buildBookMonths(events, "2026-12");
    expect(resolveBookPosition(months, "2026-11", 1, 99)).toEqual({ index: 0, page: 0 });
  });
});

describe("paper curl", () => {
  it("conserves sheet length through the flat section, curved arc and free end", () => {
    for (const grip of [0, 0.4, 1]) {
      for (const y of [0, 0.5, 1]) {
        let previous = 1;
        for (let i = 0; i <= 100; i++) {
          const { flat, radius, angle, tail, ridge, height } = curlSection(i / 100, grip, y);
          expect(flat + radius * angle + tail).toBeCloseTo(1);
          expect(height).toBeGreaterThanOrEqual(0);
          expect(ridge).toBeLessThanOrEqual(previous + 1e-8);
          previous = ridge;
        }
        expect(previous).toBeCloseTo(0);
      }
    }
  });

  it("bends near the finger, shows the paper back and reverses the tilt at the opposite corner", () => {
    const rows = curlProfile(0.46, 0.1, 380, 640);
    const mirrored = curlProfile(0.46, 0.9, 380, 640).reverse();
    expect(rows[0].ridge).toBeLessThan(rows[20].ridge);
    expect(rows[10].ridge).toBeLessThan((rows[0].ridge + rows[20].ridge) / 2);
    rows.forEach((row, i) => {
      expect(row.tip).toBeLessThan(row.ridge);
      expect(row.ridge).toBeCloseTo(mirrored[i].ridge);
      expect(row.tipY + mirrored[i].tipY).toBeCloseTo(640);
    });
  });

  it("retraces the same curl and hands the sheet over at the spine", () => {
    expect(curlPhase("single", true, 0.7)).toBeCloseTo(curlPhase("single", false, 0.3));
    expect(curlPhase("right", false, 0.25)).toBe(0.5);
    expect(curlPhase("left", true, 0.25)).toBe(1);
    expect(curlPhase("right", false, 0.75)).toBe(1);
    expect(curlPhase("left", true, 0.75)).toBe(0.5);
  });
});

describe("adjacentBookPage", () => {
  const months = buildBookMonths([
    event(5, "2026-12-12T01:00:00Z"),
    event(1, "2026-11-14T01:00:00Z"),
    event(4, "2026-12-02T01:00:00Z"),
    event(3, "2026-12-01T01:00:00Z"),
    event(2, "2026-11-30T01:00:00Z"),
  ], "2027-01");

  it.each([
    { spread: false, pages: [[1], [2], [3], [4], [5], []] },
    { spread: true, pages: [[1], [2], [3], [4, 5], []] },
  ])("retraces every page across November, December and empty January (spread=$spread)", ({ spread, pages }) => {
    for (const direction of [1, -1] as const) {
      let monthIndex = direction === 1 ? 0 : months.length - 1;
      let page = 0;
      const expected = direction === 1 ? pages : [...pages].reverse();
      for (const [i, ids] of expected.entries()) {
        const sheets = entrySheets(months[monthIndex].days);
        const { left, right } = spreadSheets(page);
        const visible = spread ? sheets.slice(left ?? 0, right + 1) : sheets.slice(page, page + 1);
        expect(visible.map(sheet => sheet.event.id)).toEqual(ids);
        const target = adjacentBookPage(months, monthIndex, page, spread, direction);
        expect(target === null).toBe(i === expected.length - 1);
        if (target) {
          monthIndex = months.indexOf(target.month);
          page = sheetPage(target.sheetIndex, spread);
        }
      }
    }
  });
});

describe("month helpers", () => {
  it("shifts across year boundaries", () => {
    expect(shiftMonthKey("2026-01", -1)).toBe("2025-12");
    expect(shiftMonthKey("2025-12", 1)).toBe("2026-01");
    expect(shiftMonthKey("2026-05", 14)).toBe("2027-07");
  });

  it("returns whole-month ranges and recognizes them", () => {
    expect(monthDateRange("2024-02")).toEqual({ start: "2024-02-01", end: "2024-02-29" });
    expect(monthKeyForRange("2026-11-01", "2026-11-30")).toBe("2026-11");
    expect(monthKeyForRange("2026-11-01", "2026-11-29")).toBeNull();
    expect(monthKeyForRange("2026-10-01", "2026-11-30")).toBeNull();
  });

  it("builds a Monday-first calendar padded to full weeks", () => {
    const weeks = monthCalendar("2026-11");
    expect(weekdayLabel("2026-11-01")).toBe("周日");
    expect(weeks[0].slice(0, 6)).toEqual([null, null, null, null, null, null]);
    expect(weeks[0][6]).toEqual({ dateKey: "2026-11-01", day: 1 });
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(30);
  });

  it("finds neighbors only inside the book", () => {
    expect(neighborIndex(3, 0, -1)).toBeNull();
    expect(neighborIndex(3, 2, 1)).toBeNull();
    expect(neighborIndex(3, 1, 1)).toBe(2);
  });

  it("disables months outside range and empty months when entries are required", () => {
    const counts = new Map([["2026-03", 2]]);
    const cells = yearMonthCells(2026, counts, { minMonth: "2026-02", maxMonth: "2026-11", requireEntries: true });
    const state = Object.fromEntries(cells.map((cell) => [cell.month, cell.disabled]));
    expect(state[1]).toBe(true);
    expect(state[3]).toBe(false);
    expect(state[4]).toBe(true);
    expect(state[11]).toBe(false);
    expect(state[12]).toBe(true);
    const loose = yearMonthCells(2026, counts, { minMonth: "2026-02", maxMonth: "2026-11", requireEntries: false });
    expect(loose.find((cell) => cell.month === 4)?.disabled).toBe(false);
  });
});

describe("swipeDirection", () => {
  it("rejects vertical, diagonal and short gestures even with a fast horizontal tail", () => {
    expect(swipeDirection(-80, 200, -600)).toBeNull();
    expect(swipeDirection(80, 70, 600)).toBeNull();
    expect(swipeDirection(12, 2, 800)).toBeNull();
    expect(swipeDirection(-35, 2, 800)).toBeNull();
  });

  it("accepts deliberate swipes and quick horizontal flicks", () => {
    expect(swipeDirection(-60, 8, 0)).toBe(1);
    expect(swipeDirection(32, -6, 500)).toBe(-1);
  });
});

describe("wheel turns", () => {
  it("accepts vertical mouse scrolling only on desktop and ignores ambiguous diagonals", () => {
    expect(wheelDistance(20, 120, 0, true)).toBe(120);
    expect(wheelDistance(0, -3, 1, true)).toBe(-48);
    expect(wheelDistance(0, 1, 2, true)).toBe(100);
    expect(wheelDistance(0, 120, 0, false)).toBe(0);
    expect(wheelDistance(-100, 5, 0, false)).toBe(-100);
    expect(wheelDistance(62, 60, 0, true)).toBe(0);
  });

  it("turns once for a long inertial burst and accepts a new gesture after release", () => {
    const turn = createWheelTurn();
    expect(turn(15, 0)).toBeNull();
    expect(turn(30, 30)).toBe(1);
    for (let time = 60; time <= 1200; time += 60) expect(turn(80, time)).toBeNull();
    expect(turn(-100, 1450)).toBe(-1);
  });
});

describe("entrySheets", () => {
  const month = buildBookMonths(
    [
      event(1, "2026-11-05T03:00:00Z"),
      event(2, "2026-11-05T02:00:00Z"),
      event(3, "2026-11-05T01:00:00Z"),
      event(4, "2026-11-02T03:00:00Z"),
    ],
    "2026-11",
  )[0];

  it("never merges multiple entries on one day or inserts a calendar-only sheet", () => {
    const sheets = entrySheets(month.days);
    expect(monthCalendar(month.key)).toHaveLength(6);
    expect(sheets.map(({ event, continued }) => [event.id, continued])).toEqual([
      [4, false], [3, false], [2, true], [1, true],
    ]);
    expect(sheets.findIndex(({ day }) => day.dateKey === "2026-11-05")).toBe(1);
    expect(entrySheets([])).toEqual([]);
  });

  it.each([0, 1, 2, 3, 4, 5, 20, 21])("turns through %i entries in order, with the calendar only on the first left page", (count) => {
    const pairs = Array.from({ length: spreadCount(count) }, (_, i) => spreadSheets(i));
    expect(pairs[0].left).toBeNull();
    const indices = pairs.flatMap(({ left, right }) => left === null ? [right] : [left, right]);
    expect(indices.slice(0, count)).toEqual(Array.from({ length: count }, (_, i) => i));
    expect(indices.length - count).toBeLessThanOrEqual(1);
    for (const index of indices) {
      expect(Object.values(pairs[sheetPage(index, true)])).toContain(index);
      expect(sheetPage(index, false)).toBe(index);
    }
  });

  it("maps sheets onto spreads with the month overview first", () => {
    expect(spreadCount(1)).toBe(1);
    expect(spreadCount(2)).toBe(2);
    expect(spreadCount(4)).toBe(3);
    expect(spreadSheets(0)).toEqual({ left: null, right: 0 });
    expect(spreadSheets(2)).toEqual({ left: 3, right: 4 });
    expect(sheetPage(3, true)).toBe(2);
    expect(sheetPage(3, false)).toBe(3);
  });
});
