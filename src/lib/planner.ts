// Planner helpers: dates, urgency and "what's next" for a task. No React here.
import type { ChecklistItem, Priority, Stage, Task } from "./types";
import { STAGES } from "./types";

/** Today's date as YYYY-MM-DD in the user's own time zone. */
export function todayISO(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return todayISO(new Date(y, m - 1, d + n));
}

/** Whole days from today to the date (negative = late). */
export function daysUntil(iso: string, today = todayISO()): number {
  const [y1, m1, d1] = today.split("-").map(Number);
  const [y2, m2, d2] = iso.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/** The coming Thursday (end of the Sunday–Thursday work week), or next week's if today is Thursday. */
export function endOfWeek(today = todayISO()): string {
  const [y, m, d] = today.split("-").map(Number);
  const dow = new Date(y, m - 1, d).getDay(); // 0 = Sunday
  const ahead = (4 - dow + 7) % 7 || 7;
  return addDays(today, ahead);
}

export function isDone(t: Task): boolean {
  return t.kind === "simple" ? t.status === "done" : t.stage === "published";
}

/** Steps that belong to the task's current stage (all steps for simple tasks). */
export function stageItems(t: Task, stage: Stage = t.stage): ChecklistItem[] {
  if (t.kind === "simple") return t.checklist_items;
  return t.checklist_items.filter((i) => (i.stage ?? "pre") === stage);
}

export function nextStep(t: Task): ChecklistItem | undefined {
  return stageItems(t).find((i) => !i.done);
}

export function nextStage(s: Stage): Stage | null {
  const i = STAGES.indexOf(s);
  return i < STAGES.length - 1 ? STAGES[i + 1] : null;
}

/**
 * The date that matters most right now: the earliest of the next open step dates in the
 * current stage, the current stage's date and the task's due date.
 */
export function focusDate(t: Task): string | null {
  const dates: string[] = [];
  if (t.due_date) dates.push(t.due_date);
  if (t.kind === "production") {
    const stageDue = t.stage === "pre" ? t.pre_due : t.stage === "production" ? t.production_due : t.stage === "post" ? t.post_due : null;
    if (stageDue) dates.push(stageDue);
  }
  if (!isDone(t)) for (const i of stageItems(t)) if (!i.done && i.due_date) dates.push(i.due_date);
  return dates.length ? dates.sort()[0] : null;
}

/** Due within 3 days (or late) always counts as Now, whatever priority was picked. */
export function lane(t: Task, today = todayISO()): Priority {
  const d = focusDate(t);
  if (d && daysUntil(d, today) <= 3) return "now";
  return t.priority;
}

const P: Record<Priority, number> = { now: 0, soon: 1, later: 2 };

/** Most urgent first: late, then soonest date, then priority, then oldest. */
export function byUrgency(today = todayISO()) {
  return (a: Task, b: Task) => {
    const da = focusDate(a);
    const db = focusDate(b);
    const la = P[lane(a, today)];
    const lb = P[lane(b, today)];
    if (la !== lb) return la - lb;
    if (da && db && da !== db) return da < db ? -1 : 1;
    if (da && !db) return -1;
    if (!da && db) return 1;
    if (P[a.priority] !== P[b.priority]) return P[a.priority] - P[b.priority];
    return a.created_at.localeCompare(b.created_at);
  };
}

export type LinkKind = "video" | "doc" | "post" | "design" | "link";

export function linkKind(url: string): LinkKind {
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "link";
  }
  if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com)$/.test(host)) return "video";
  if (/(^|\.)(instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|linkedin\.com|threads\.net)$/.test(host)) return "post";
  if (/(^|\.)(figma\.com|canva\.com|behance\.net|dribbble\.com|pinterest\.com)$/.test(host)) return "design";
  if (/(^|\.)(docs\.google\.com|drive\.google\.com|dropbox\.com|notion\.so|onedrive\.live\.com|sharepoint\.com)$/.test(host)) return "doc";
  return "link";
}

export function linkLabel(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "") + (u.pathname.length > 1 ? u.pathname : "");
  } catch {
    return url;
  }
}

export function initials(name: string): string {
  // Words only: "Ahmed (camera)" -> "AC", "omar.h" -> "OH".
  const parts = name.trim().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/**
 * Steps drive the stage. After a step is ticked or unticked, returns the stage the task
 * should move to, or null to stay. Finishing every step of the current stage moves the
 * task on (Post-production stops there: publishing stays a deliberate click). Unticking
 * a step of an earlier stage brings the task back to that stage.
 */
export function stageAfterStep(t: Task, item: ChecklistItem, done: boolean): Stage | null {
  if (t.kind !== "production") return null;
  const s = item.stage ?? "pre";
  const cur = STAGES.indexOf(t.stage);
  const at = STAGES.indexOf(s);
  if (!done) return at < cur ? s : null;
  // Only Pre-production has steps; Shooting and Post are marked done by hand.
  if (s !== t.stage || t.stage !== "pre" || t.is_setup) return null;
  const list = t.checklist_items.filter((i) => (i.stage ?? "pre") === s);
  const allDone = list.length > 0 && list.every((i) => (i.id === item.id ? done : i.done));
  return allDone ? nextStage(s) : null;
}

/** Episodes of an ongoing program have no Pre-production of their own (the program was set up once). */
export function skipsPre(t: Task, ongoing: boolean | undefined): boolean {
  return !!ongoing && t.kind === "production" && t.stage !== "pre" && !t.checklist_items.some((i) => (i.stage ?? "pre") === "pre");
}
