import { supabase } from "./supabase";
import type { Brand, Crew, ShowFormat, TaskTemplate, TemplateStep, Priority, Stage, TaskKind, TaskStatus } from "./types";

// Thin wrappers around database writes. Permissions are enforced by the database;
// these just surface errors.
function check<T extends { error: { message: string } | null }>(r: T): T {
  if (r.error) throw new Error(r.error.message);
  return r;
}

export type TaskPatch = Partial<{
  title: string;
  brand: Brand;
  show_id: string | null;
  status: TaskStatus;
  kind: TaskKind;
  stage: Stage;
  priority: Priority;
  due_date: string | null;
  pre_due: string | null;
  production_due: string | null;
  post_due: string | null;
  notes: string;
}>;

export async function updateTask(id: string, patch: TaskPatch) {
  check(await supabase.from("tasks").update(patch).eq("id", id));
}

export async function createTask(v: TaskPatch & { title: string; brand: Brand }) {
  const r = check(await supabase.from("tasks").insert(v).select("id").single());
  return (r.data as { id: string }).id;
}

export async function deleteTask(id: string) {
  check(await supabase.from("tasks").delete().eq("id", id));
}

export async function addChecklistItem(task_id: string, text: string, position: number, stage: Stage | null = null) {
  check(await supabase.from("checklist_items").insert({ task_id, text, position, stage }));
}

export async function updateChecklistItem(id: string, patch: Partial<{ text: string; done: boolean; position: number; assignee_profile_id: string | null; assignee_crew_id: string | null; due_date: string | null; days_before_due: number | null }>) {
  check(await supabase.from("checklist_items").update(patch).eq("id", id));
}

export async function deleteChecklistItem(id: string) {
  check(await supabase.from("checklist_items").delete().eq("id", id));
}

export async function addLink(task_id: string, url: string, position: number) {
  check(await supabase.from("task_links").insert({ task_id, url, position }));
}

export async function deleteLink(id: string) {
  check(await supabase.from("task_links").delete().eq("id", id));
}

export async function addAssignee(task_id: string, profile_id: string) {
  check(await supabase.from("task_assignees").insert({ task_id, profile_id }));
}

export async function removeAssignee(task_id: string, profile_id: string) {
  check(await supabase.from("task_assignees").delete().eq("task_id", task_id).eq("profile_id", profile_id));
}

/** Add someone without an account. Returns the existing entry if the name is already there. */
export async function addCrew(name: string): Promise<Crew> {
  const clean = name.trim().replace(/\s+/g, " ");
  const found = await supabase.from("crew").select("*").ilike("name", clean.replace(/[\\%_]/g, "\\$&")).maybeSingle();
  if (found.data) return found.data as Crew;
  return check(await supabase.from("crew").insert({ name: clean }).select().single()).data as Crew;
}

export async function deleteCrew(id: string) {
  check(await supabase.from("crew").delete().eq("id", id));
}

export async function addCrewToTask(task_id: string, crew_id: string) {
  check(await supabase.from("task_crew").insert({ task_id, crew_id }));
}

export async function removeCrewFromTask(task_id: string, crew_id: string) {
  check(await supabase.from("task_crew").delete().eq("task_id", task_id).eq("crew_id", crew_id));
}

// ---------- Templates ----------

/** Add a template's steps to a task. Step dates are counted back from the due date (if any). */
export async function applyTemplate(task_id: string, tpl: TaskTemplate, due: string | null, startPosition = 0) {
  const rows = tpl.template_steps.map((s, i) => ({
    task_id,
    text: s.text,
    stage: s.stage,
    position: startPosition + i,
    days_before_due: s.days_before_due,
    due_date: due && s.days_before_due !== null ? shiftISO(due, -s.days_before_due) : null,
  }));
  if (rows.length) check(await supabase.from("checklist_items").insert(rows));
}

function shiftISO(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export async function createTemplate(name: string, position: number) {
  return check(await supabase.from("task_templates").insert({ name, position }).select("id").single()).data as { id: string };
}

export async function updateTemplate(id: string, patch: Partial<{ name: string; format: ShowFormat | null }>) {
  check(await supabase.from("task_templates").update(patch).eq("id", id));
}

export async function deleteTemplate(id: string) {
  check(await supabase.from("task_templates").delete().eq("id", id));
}

export async function addTemplateStep(v: Pick<TemplateStep, "template_id" | "stage" | "text" | "days_before_due" | "position">) {
  check(await supabase.from("template_steps").insert(v));
}

export async function updateTemplateStep(id: string, patch: Partial<Pick<TemplateStep, "text" | "days_before_due" | "position">>) {
  check(await supabase.from("template_steps").update(patch).eq("id", id));
}

export async function deleteTemplateStep(id: string) {
  check(await supabase.from("template_steps").delete().eq("id", id));
}
