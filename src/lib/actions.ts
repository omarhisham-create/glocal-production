import { supabase } from "./supabase";
import type { Brand, Crew, Priority, Stage, TaskKind, TaskStatus } from "./types";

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

export async function updateChecklistItem(id: string, patch: Partial<{ text: string; done: boolean; position: number; assignee_profile_id: string | null; assignee_crew_id: string | null; due_date: string | null }>) {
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
