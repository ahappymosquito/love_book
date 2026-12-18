// Pick the active date range and summarize the shared, unpublished parts of a meeting.
import type { TodoMeetingOut } from "./types";

export const prompts = {
  food: ["吃了什么", "哪道菜最想再点一次？一起吃饭时聊了什么？"],
  play: ["去了哪里", "一起做了什么？有没有意外发现的小地方？"],
  stay: ["住在哪里", "住的地方舒服吗？窗外能看到什么？"],
  mood: ["心情如何", "哪一刻最想把时间留住？也可以写下小遗憾。"],
  photo: ["留张照片", "这张照片里，有什么只有你们知道的故事？"],
} as const;

export type Topic = keyof typeof prompts;
export interface DiaryNote {
  id: number;
  day: string;
  author_id: number;
  topic: Topic;
  body: string;
  mood: string;
  photo_count: number;
  summary_id: number | null;
}
export type Diary = { notes: DiaryNote[]; summary_id: number | null };

export function diaryMeeting(meetings: TodoMeetingOut[], today: string, selected: number | null) {
  const current = meetings.find((meeting) => meeting.id === selected);
  if (current) return current;
  // The plan endpoint orders ranges from oldest to newest. Prefer today, then a recent date to finish.
  return meetings.filter((meeting) => meeting.started_on <= today).at(-1) ?? meetings[0] ?? null;
}

export function diaryStats(notes: DiaryNote[]) {
  return {
    pending: notes.filter((note) => !note.summary_id).length,
    pictures: notes.reduce((sum, note) => sum + note.photo_count, 0),
    topics: new Set(notes.flatMap((note) => [note.topic, ...(note.photo_count ? ["photo"] : []), ...(note.mood ? ["mood"] : [])])),
  };
}
