// "What's on your mind" (Omar only): fixed rules, no AI, nothing paid.
// It understands a program name, a day, and a few action words, in Arabic or English.
// Anything else goes to the ideas shelf. Nothing changes until Omar confirms.
import { addDays, isDone, todayISO } from "./planner";
import type { Show, Task } from "./types";

export type MindAction = "shoot" | "publish" | "edit";

export type MindResult =
  | { kind: "plan"; show: Show; task: Task | null; action: MindAction; date: string }
  | { kind: "needDay"; show: Show; task: Task | null; action: MindAction }
  | { kind: "idea"; text: string };

const DAYS: [RegExp, number][] = [
  [/\b(sun|sunday)\b|الأحد|الاحد|الحد/, 0],
  [/\b(mon|monday)\b|الإثنين|الاثنين|الاتنين|الإتنين/, 1],
  [/\b(tue|tues|tuesday)\b|الثلاثاء|التلات|التلاتاء/, 2],
  [/\b(wed|wednesday)\b|الأربعاء|الاربعاء|الأربع|الاربع/, 3],
  [/\b(thu|thur|thurs|thursday)\b|الخميس/, 4],
  [/\b(fri|friday)\b|الجمعة|الجمعه/, 5],
  [/\b(sat|saturday)\b|السبت/, 6],
];

const ACTIONS: [RegExp, MindAction][] = [
  [/publish|post\b|upload|release|نشر|انشر|أنشر|ينزل|نزل|أنزل|انزل/, "publish"],
  [/\bedit|montage|مونتاج|مونتير|إديت|اديت/, "edit"],
  [/shoot|film|record|صور|أصور|اصور|تصوير|نصور|يصور/, "shoot"],
];

/** The date for a day word, counting from today (today itself if it's that day). */
export function dayFrom(text: string, today = todayISO()): string | null {
  const s = text.toLowerCase();
  if (/\btoday\b|النهارده|النهاردة|اليوم/.test(s)) return today;
  if (/\btomorrow\b|بكرة|بكره|غدا|غداً/.test(s)) return addDays(today, 1);
  const iso = s.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (iso) return iso[0];
  const dm = s.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (dm) {
    const [y] = today.split("-").map(Number);
    const d = `${y}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
    return d < today ? `${y + 1}${d.slice(4)}` : d;
  }
  for (const [re, dow] of DAYS) {
    if (re.test(s)) {
      const [y, m, d] = today.split("-").map(Number);
      const now = new Date(y, m - 1, d).getDay();
      return addDays(today, (dow - now + 7) % 7);
    }
  }
  return null;
}

export function parseMind(text: string, shows: Show[], tasks: Task[], today = todayISO()): MindResult {
  const s = text.toLowerCase();
  // Longest name first, so "Minis 12" beats "Minis".
  const show = [...shows].sort((a, b) => b.name.length - a.name.length).find((x) => x.name.trim() && s.includes(x.name.trim().toLowerCase()));
  if (!show) return { kind: "idea", text: text.trim() };
  const action = ACTIONS.find(([re]) => re.test(s))?.[1] ?? "shoot";
  // The next video of that program that isn't published yet.
  const task = tasks.filter((t) => t.show_id === show.id && !t.is_setup && !isDone(t)).sort((a, b) => a.created_at.localeCompare(b.created_at))[0] ?? null;
  const date = dayFrom(text, today);
  if (!date) return { kind: "needDay", show, task, action };
  return { kind: "plan", show, task, action, date };
}

export const actionField: Record<MindAction, "production_due" | "due_date" | "post_due"> = {
  shoot: "production_due",
  publish: "due_date",
  edit: "post_due",
};
