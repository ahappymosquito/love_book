// Check calendar popup eligibility, anonymous per-user dismissal keys and same-day grouping.
import { expect, it } from "vitest";
import { reminderKey, remindersFor, reminderStamp } from "./celebrations";
import type { SpecialDay } from "./together";

const today = "2026-12-25";
function entry(kind: SpecialDay["kind"], label: string, id: number | null = null): SpecialDay {
  return { day: today, kind, label, id, event_id: null, meeting_id: null, original: null };
}

it("combines personal reminders and registered festivals without weekly or monthly interruptions", () => {
  const items = [
    entry("week", "一周"), entry("festival", "圣诞节"), entry("month", "一个月"),
    entry("birthday", "生日"), entry("festival", "其他节日"), entry("custom", "去看雪", 123),
    entry("hundred", "100 天"), entry("year", "一周年"), { ...entry("custom", "明天"), day: "2026-12-26" },
  ];
  const reminders = remindersFor(items, today, ["圣诞节"]);
  expect(reminders.map((item) => item.label)).toEqual(["去看雪", "生日", "一周年", "100 天", "圣诞节"]);
  const stamp = reminderStamp(today, reminders);
  expect(stamp).not.toContain("去看雪");
  expect(reminderStamp(today, [...reminders].reverse())).toBe(stamp);
  expect(reminderStamp(today, [...reminders, entry("custom", "相遇", 321)])).not.toBe(stamp);
  expect(reminderKey(1, 2)).not.toBe(reminderKey(1, 3));
  expect(reminderKey(1, 2)).not.toBe(reminderKey(3, 2));
});
