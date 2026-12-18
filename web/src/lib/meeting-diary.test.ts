// Cover historical meeting selection and summary counts for multi-visit records.
import { expect, it } from "vitest";
import { diaryMeeting, diaryStats, type DiaryNote } from "./meeting-diary";

it("prioritizes an explicit date, then today, recent history, or the first future date", () => {
  const meetings = [1, 2, 5].map((id) => ({ id, started_on: `2026-06-0${id}`, ended_on: `2026-06-0${id}`, title: "约会" }));
  expect(diaryMeeting(meetings, "2026-06-02", 1)?.id).toBe(1);
  expect(diaryMeeting(meetings, "2026-06-02", null)?.id).toBe(2);
  expect(diaryMeeting(meetings, "2026-06-04", null)?.id).toBe(2);
  expect(diaryMeeting(meetings, "2026-05-20", null)?.id).toBe(1);
  expect(diaryMeeting([], "2026-05-20", null)).toBeNull();
});

it("counts photos and feelings even when attached to a meal, and only publishes new notes", () => {
  const notes = [{ topic: "food", photo_count: 2, mood: "放松", summary_id: 1 },
    { topic: "stay", photo_count: 1, mood: "", summary_id: null }] as DiaryNote[];
  expect(diaryStats(notes)).toEqual({ pending: 1, pictures: 3, topics: new Set(["food", "stay", "photo", "mood"]) });
});
