// 首页手账按北京时间从早到晚排列，默认打开最新记录，详情返回时按记录或原页定位。
// 每件小事独占一页，首个对开左页是月历；处理跨月定位与触屏绕装订边翻页。
// 另外提供周一开头的月历格、选月网格的可选范围、相邻页查找和整月起止日期（给 /journal 导出用）。

import { shanghaiDateKey, shanghaiMonthKey } from "./dates";
import type { EventSummary } from "./types";

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export interface BookDay {
  dateKey: string;
  day: number;
  weekday: string;
  events: EventSummary[];
}

export interface BookMonthStats {
  entries: number;
  meetings: number;
  photos: number;
  gifts: number;
}

export interface BookMonth {
  key: string;
  year: number;
  month: number;
  days: BookDay[];
  stats: BookMonthStats;
}

export function eventDateKey(event: Pick<EventSummary, "occurred_at" | "created_at">): string {
  return shanghaiDateKey(event.occurred_at ?? event.created_at);
}

export function eventTime(event: Pick<EventSummary, "occurred_at" | "created_at">): number {
  return new Date(event.occurred_at ?? event.created_at).getTime();
}

export function weekdayLabel(dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
}

export function monthParts(key: string): { year: number; month: number } {
  const [year, month] = key.split("-").map(Number);
  return { year, month };
}

export function monthKeyOf(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function shiftMonthKey(key: string, delta: number): string {
  const { year, month } = monthParts(key);
  const index = year * 12 + (month - 1) + delta;
  return monthKeyOf(Math.floor(index / 12), (index % 12) + 1);
}

export function daysInMonth(key: string): number {
  const { year, month } = monthParts(key);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthDateRange(key: string): { start: string; end: string } {
  return { start: `${key}-01`, end: `${key}-${String(daysInMonth(key)).padStart(2, "0")}` };
}

/** 若 start/end 恰好覆盖一个自然月，返回该月 key。 */
export function monthKeyForRange(start: string, end: string): string | null {
  if (!start || !end || start.slice(0, 7) !== end.slice(0, 7)) return null;
  const key = start.slice(0, 7);
  const range = monthDateRange(key);
  return range.start === start && range.end === end ? key : null;
}

export function buildBookMonths(events: EventSummary[], currentMonth: string = shanghaiMonthKey()): BookMonth[] {
  const byMonth = new Map<string, Map<string, EventSummary[]>>();
  byMonth.set(currentMonth, new Map());
  for (const event of events) {
    const dateKey = eventDateKey(event);
    const monthKey = dateKey.slice(0, 7);
    const days = byMonth.get(monthKey) ?? new Map<string, EventSummary[]>();
    days.set(dateKey, [...(days.get(dateKey) ?? []), event]);
    byMonth.set(monthKey, days);
  }

  return [...byMonth.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, dayMap]) => {
      const days = [...dayMap.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([dateKey, dayEvents]) => ({
          dateKey,
          day: Number(dateKey.slice(8, 10)),
          weekday: weekdayLabel(dateKey),
          events: [...dayEvents].sort((left, right) => eventTime(left) - eventTime(right) || left.id - right.id),
        }));
      const monthEvents = days.flatMap((day) => day.events);
      return {
        key,
        ...monthParts(key),
        days,
        stats: {
          entries: monthEvents.length,
          meetings: new Set(monthEvents.map((event) => event.meeting_session_id).filter((id) => id !== null)).size,
          photos: monthEvents.reduce((total, event) => total + (event.gift_masked ? 0 : event.image_count), 0),
          gifts: monthEvents.filter((event) => event.event_kind === "gift" || event.event_kind === "gift_received").length,
        },
      };
    });
}

export interface BookSheet {
  day: BookDay;
  event: EventSummary;
  continued: boolean;
}

/** 纸页与视口大小无关。同一天的记录也各占一页，日期跳转取当天第一张。 */
export function entrySheets(days: BookDay[]): BookSheet[] {
  return days.flatMap((day) => day.events.map((event, index) => ({ day, event, continued: index > 0 })));
}

/** 将鼠标滚轮与触控板的像素、行和页单位统一为有方向的翻页距离。 */
export function wheelDistance(x: number, y: number, mode: number, allowVertical: boolean): number {
  const horizontal = Math.abs(x) > Math.abs(y) * 1.5;
  const vertical = allowVertical && Math.abs(y) > Math.abs(x) * 1.5;
  const delta = horizontal ? x : vertical ? y : 0;
  return delta * (mode === 1 ? 16 : mode === 2 ? 100 : 1);
}

/** 一次连续滚动只翻一次，惯性尾段延续锁定，停下来再滚才开始下一次。 */
export function createWheelTurn() {
  let lastAt = -Infinity;
  let total = 0;
  let turned = false;
  return (distance: number, now: number): 1 | -1 | null => {
    if (now - lastAt > 160) {
      total = 0;
      turned = false;
    }
    lastAt = now;
    if (turned) return null;
    if (total * distance < 0) total = 0;
    total += distance;
    if (Math.abs(total) < 40) return null;
    turned = true;
    return total > 0 ? 1 : -1;
  };
}

/** 抬手时重新判定方向，短距离的竖滑抖动和反向甩尾都不触发翻页。 */
export function swipeDirection(x: number, y: number, velocityX: number): -1 | 1 | null {
  const distance = Math.abs(x);
  if (distance < 24 || distance <= Math.abs(y) * 1.5) return null;
  if (distance < 56 && Math.sign(x) * velocityX < 420) return null;
  return x < 0 ? 1 : -1;
}

/** 对开模式：第 0 个对开是“月份概览 + 第 1 张纸”，之后每个对开左右各一张纸。 */
export function spreadCount(sheetCount: number): number {
  return 1 + Math.ceil(Math.max(0, sheetCount - 1) / 2);
}

export function spreadSheets(spread: number): { left: number | null; right: number } {
  return spread === 0 ? { left: null, right: 0 } : { left: spread * 2 - 1, right: spread * 2 };
}

export function sheetPage(sheetIndex: number, spread: boolean): number {
  return spread ? Math.ceil(sheetIndex / 2) : sheetIndex;
}

export interface BookPosition {
  month: BookMonth;
  sheetIndex: number;
}

/** 手动翻阅和月份直达优先。没有指定位置时跳过空月，整本空白才打开当月首页。 */
export function resolveBookPosition(months: BookMonth[], monthKey: string | null, sheetIndex: number, eventId?: number) {
  if (eventId !== undefined) {
    for (const [index, month] of months.entries()) {
      let page = 0;
      for (const day of month.days) {
        const offset = day.events.findIndex(event => event.id === eventId);
        if (offset >= 0) return { index, page: page + offset };
        page += day.events.length;
      }
    }
  }
  const requested = months.findIndex(month => month.key === monthKey);
  if (requested >= 0) {
    return { index: requested, page: Math.min(sheetIndex, Math.max(0, months[requested].stats.entries - 1)) };
  }
  for (let index = months.length - 1; index >= 0; index--) {
    const count = months[index].stats.entries;
    if (count) return { index, page: count - 1 };
  }
  return { index: 0, page: 0 };
}

/** 书脊位置不动。顺翻揭起当前页，回翻让上一页从竖直落回，两者经过同一组角度。 */
export function pageFold(direction: 1 | -1, progress: number) {
  const fraction = Math.max(0, Math.min(1, progress));
  const exposed = direction === 1 ? fraction : 1 - fraction;
  const angle = Math.acos(1 - exposed);
  return { degrees: -angle * 180 / Math.PI, shade: 0.48 * Math.sin(angle) };
}

/** page 是当前单页或对开下标。顺翻接下月首页，回翻接上月末页。 */
export function adjacentBookPage(
  months: BookMonth[], index: number, page: number, spread: boolean, direction: 1 | -1,
): BookPosition | null {
  const month = months[index];
  const target = page + direction;
  if (target >= 0 && target <= sheetPage(Math.max(0, month.stats.entries - 1), spread)) {
    return { month, sheetIndex: spread ? spreadSheets(target).left ?? 0 : target };
  }
  const adjacent = neighborIndex(months.length, index, direction);
  if (adjacent === null) return null;
  const neighbor = months[adjacent];
  return { month: neighbor, sheetIndex: direction < 0 ? Math.max(0, neighbor.stats.entries - 1) : 0 };
}

export type CalendarCell = { dateKey: string; day: number } | null;

/** 周一开头的整月格子，前后用 null 补齐到整周。 */
export function monthCalendar(key: string): CalendarCell[][] {
  const total = daysInMonth(key);
  const firstWeekday = (new Date(`${key}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells: CalendarCell[] = Array.from({ length: firstWeekday }, () => null);
  for (let day = 1; day <= total; day += 1) {
    cells.push({ dateKey: `${key}-${String(day).padStart(2, "0")}`, day });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: CalendarCell[][] = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

export function neighborIndex(length: number, index: number, direction: 1 | -1): number | null {
  const next = index + direction;
  return next >= 0 && next < length ? next : null;
}

export interface MonthCell {
  key: string;
  month: number;
  count: number;
  disabled: boolean;
}

/** 选月网格：早于 minMonth、晚于 maxMonth 的月份不可选；requireEntries 时空月份也不可选（maxMonth 当月除外）。 */
export function yearMonthCells(
  year: number,
  counts: ReadonlyMap<string, number>,
  { minMonth, maxMonth, requireEntries }: { minMonth: string; maxMonth: string; requireEntries: boolean },
): MonthCell[] {
  return Array.from({ length: 12 }, (_, index) => {
    const key = monthKeyOf(year, index + 1);
    const count = counts.get(key) ?? 0;
    const outOfRange = key < minMonth || key > maxMonth;
    return {
      key,
      month: index + 1,
      count,
      disabled: outOfRange || (requireEntries && count === 0 && key !== maxMonth),
    };
  });
}
