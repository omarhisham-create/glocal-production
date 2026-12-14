import { supabase } from "./supabase";
import type { Brand, TaskStatus } from "./types";

// Thin wrappers around database writes. Permissions are enforced by the database;
// these just surface errors.
function check<T extends { error: { message: string } | null }>(r: T): T {
  if (r.error) throw new Error(r.error.message);
  return r;
}

export async function updateTask(id: string, patch: Partial<{ title: string; brand: Brand; show_id: string | null; status: TaskStatus }>) {
  check(await supabase.from("tasks").update(patch).eq("id", id));
}

export async function createTask(v: { title: string; brand: Brand; show_id: string | null; status: TaskStatus }) {
  const r = check(await supabase.from("tasks").insert(v).select("id").single());
  return (r.data as { id: string }).id;
}

export async function deleteTask(id: string) {
  check(await supabase.from("tasks").delete().eq("id", id));
}

export async function addChecklistItem(task_id: string, text: string, position: number) {
  check(await supabase.from("checklist_items").insert({ task_id, text, position }));
}

export async function updateChecklistItem(id: string, patch: Partial<{ text: string; done: boolean; position: number }>) {
  check(await supabase.from("checklist_items").update(patch).eq("id", id));
}

export async function deleteChecklistItem(id: string) {
  check(await supabase.from("checklist_items").delete().eq("id", id));
}
