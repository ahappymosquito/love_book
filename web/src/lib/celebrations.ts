// Choose one day of homepage reminders, ordered by personal significance. Storage never includes private labels.
import type { SpecialDay } from "./together";

const priority = { custom: 0, birthday: 1, year: 2, hundred: 3, festival: 4, week: 5, month: 6 };

export function remindersFor(items: SpecialDay[], day: string, festivalNames: readonly string[]) {
  return items.filter((item) => item.day === day && item.kind !== "week" && item.kind !== "month" &&
    (item.kind !== "festival" || festivalNames.includes(item.label)))
    .sort((a, b) => priority[a.kind] - priority[b.kind]);
}

export function reminderKey(pair: number, user: number) {
  return `love-book:celebrated:${pair}:${user}`;
}

export function reminderStamp(day: string, items: SpecialDay[]) {
  return day + "|" + items.map((item) => item.kind + (item.id ?? "")).sort().join(",");
}
