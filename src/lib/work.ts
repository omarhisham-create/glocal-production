import { localTitle, type Key } from "./i18n";
// Everything someone has to do, in one list: Pre-production steps, Shooting, Post-production, and the day a video goes out.
import type { ChecklistItem, Person, Task } from "./types";
import { STAGES } from "./types";
import { isDone } from "./planner";

export type WorkKind = "step" | "shoot" | "post" | "out";

export interface WorkItem {
  key: string;
  kind: WorkKind;
  task: Task;
  /** The step, for kind "step". */
  item?: ChecklistItem;
  people: Person[];
  date: string | null;
  done: boolean;
}

export const WORK_COLOR: Record<WorkKind, string> = {
  step: "#73c9dd",
  shoot: "#c56fcb",
  post: "#f17933",
  out: "#37ece0",
};

export function stagePeople(task: Task, stage: "production" | "post", everyone: Person[]): Person[] {
  const ids = new Set((task.stage_people ?? []).filter((s) => s.stage === stage).map((s) => s.profile_id ?? s.crew_id));
  return everyone.filter((p) => ids.has(p.id));
}

export function workItems(tasks: Task[], everyone: Person[]): WorkItem[] {
  const out: WorkItem[] = [];
  for (const task of tasks) {
    const at = STAGES.indexOf(task.stage);
    for (const item of task.checklist_items) {
      const ids = new Set((item.step_people ?? []).map((s) => s.profile_id ?? s.crew_id));
      out.push({ key: `s-${item.id}`, kind: "step", task, item, people: everyone.filter((p) => ids.has(p.id)), date: item.due_date, done: item.done });
    }
    if (task.kind !== "production") continue;
    const shoot = stagePeople(task, "production", everyone);
    if (task.production_due || shoot.length) out.push({ key: `p-${task.id}`, kind: "shoot", task, people: shoot, date: task.production_due, done: at > 1 });
    const post = stagePeople(task, "post", everyone);
    if (task.post_due || post.length) out.push({ key: `o-${task.id}`, kind: "post", task, people: post, date: task.post_due, done: at > 2 });
    if (task.due_date) out.push({ key: `d-${task.id}`, kind: "out", task, people: [], date: task.due_date, done: isDone(task) });
  }
  return out;
}

/** What's on now for a video: its next open step, or who is shooting / on post and when. */
export function nowLine(task: Task, everyone: Person[]): { text: string | null; kind: WorkKind | null; people: Person[]; date: string | null } {
  if (task.kind === "production" && task.stage === "production") return { text: null, kind: "shoot", people: stagePeople(task, "production", everyone), date: task.production_due };
  if (task.kind === "production" && task.stage === "post") return { text: null, kind: "post", people: stagePeople(task, "post", everyone), date: task.post_due };
  const list = task.kind === "production" ? task.checklist_items.filter((i) => (i.stage ?? "pre") === "pre") : task.checklist_items;
  const next = list.find((i) => !i.done);
  if (!next) return { text: null, kind: null, people: [], date: null };
  const ids = new Set((next.step_people ?? []).map((s) => s.profile_id ?? s.crew_id));
  return { text: next.text, kind: "step", people: everyone.filter((p) => ids.has(p.id)), date: next.due_date };
}

/** A video's name with its program in front ("Business Class · Episode 2"), unless the title already says it. */
export function taskName(task: Task, shows: { id: string; name: string }[], t: (k: Key) => string): string {
  const show = shows.find((s) => s.id === task.show_id);
  const title = localTitle(task.title, t);
  return show && !task.title.includes(show.name) ? `${show.name} · ${title}` : title;
}
