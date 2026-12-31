import { supabase } from "./supabase";
import type { Access, Approval, Brand, Crew, Platform, Stage as StageT, TaskImage, TaskFile, ShowFormat, TaskTemplate, TemplateStep, Priority, Stage, TaskKind, TaskStatus } from "./types";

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

export async function createTask(v: TaskPatch & { title: string; brand: Brand; is_setup?: boolean }) {
  const r = check(await supabase.from("tasks").insert(v).select("id").single());
  return (r.data as { id: string }).id;
}

export async function deleteTask(id: string) {
  // Remove the task's pictures from storage first (the rows go with the task).
  const imgs = await supabase.from("task_images").select("path").eq("task_id", id);
  const paths = (imgs.data ?? []).map((r) => r.path as string);
  if (paths.length) await supabase.storage.from(IMAGE_BUCKET).remove(paths);
  check(await supabase.from("tasks").delete().eq("id", id));
}

export async function addChecklistItem(
  task_id: string,
  text: string,
  position: number,
  stage: Stage | null = null,
  extra: Partial<{ assignee_profile_id: string | null; assignee_crew_id: string | null; due_date: string | null }> = {},
) {
  const r = check(await supabase.from("checklist_items").insert({ task_id, text, position, stage, ...extra }).select("id").single());
  return (r.data as { id: string }).id;
}

export async function updateChecklistItem(id: string, patch: Partial<{ text: string; done: boolean; position: number; assignee_profile_id: string | null; assignee_crew_id: string | null; due_date: string | null; days_before_due: number | null; needs_approval: boolean; note: string }>) {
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
export async function addCrew(name: string, extra: { title?: string | null; hiring?: boolean } = {}): Promise<Crew> {
  const clean = name.trim().replace(/\s+/g, " ");
  const found = await supabase.from("crew").select("*").ilike("name", clean.replace(/[\\%_]/g, "\\$&")).maybeSingle();
  if (found.data) return found.data as Crew;
  return check(await supabase.from("crew").insert({ name: clean, ...extra }).select().single()).data as Crew;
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

// ---------- Pictures ----------

export const IMAGE_BUCKET = "task-images";
const MAX_SIDE = 2000;
const MAX_BYTES = 5 * 1024 * 1024;

/** Thrown when the browser can't read a picture (for example HEIC on Windows). */
export class UnreadableImageError extends Error {}
export class ImageTooBigError extends Error {}

/** Shrink a photo so the free storage lasts: longest side 2000px, JPEG. GIFs stay as they are. */
async function prepareImage(file: File): Promise<{ blob: Blob; ext: string; width: number | null; height: number | null }> {
  if (file.type === "image/gif") {
    if (file.size > MAX_BYTES) throw new ImageTooBigError(file.name);
    return { blob: file, ext: "gif", width: null, height: null };
  }
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new UnreadableImageError(file.name);
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; // transparent PNGs get a white background
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  if (!blob) throw new UnreadableImageError(file.name);
  if (blob.size > MAX_BYTES) throw new ImageTooBigError(file.name);
  return { blob, ext: "jpg", width: w, height: h };
}

export async function uploadTaskImage(task_id: string, stage: StageT | null, file: File, item_id: string | null = null) {
  const { blob, ext, width, height } = await prepareImage(file);
  const path = `${task_id}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from(IMAGE_BUCKET).upload(path, blob, { contentType: ext === "gif" ? "image/gif" : "image/jpeg", upsert: false });
  if (up.error) throw new Error(up.error.message);
  const name = file.name.slice(0, 200) || null;
  const r = await supabase.from("task_images").insert({ task_id, stage, path, name, width, height, ...(item_id ? { item_id } : {}) });
  if (r.error) {
    await supabase.storage.from(IMAGE_BUCKET).remove([path]);
    throw new Error(r.error.message);
  }
}

export async function deleteTaskImage(img: TaskImage) {
  check(await supabase.from("task_images").delete().eq("id", img.id));
  await supabase.storage.from(IMAGE_BUCKET).remove([img.path]);
}

// Signed links to private pictures, kept for 50 minutes (they last an hour).
const urlCache = new Map<string, { url: string; until: number }>();
export async function imageUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const p of paths) {
    const c = urlCache.get(p);
    if (c && c.until > now) out[p] = c.url;
    else missing.push(p);
  }
  if (missing.length) {
    const r = await supabase.storage.from(IMAGE_BUCKET).createSignedUrls(missing, 3600);
    for (const x of r.data ?? []) {
      if (x.signedUrl && x.path) {
        urlCache.set(x.path, { url: x.signedUrl, until: now + 50 * 60 * 1000 });
        out[x.path] = x.signedUrl;
      }
    }
  }
  return out;
}

// ---------- People on a step (one or more) ----------

export async function addStepPerson(task_id: string, item_id: string, person: { id: string; crew: boolean }) {
  check(await supabase.from("step_people").insert({ task_id, item_id, profile_id: person.crew ? null : person.id, crew_id: person.crew ? person.id : null }));
}

export async function removeStepPerson(id: string) {
  check(await supabase.from("step_people").delete().eq("id", id));
}

// ---------- People on Shooting / Post-production ----------

export async function addStagePerson(task_id: string, stage: "production" | "post", person: { id: string; crew: boolean }) {
  check(await supabase.from("stage_people").insert({ task_id, stage, profile_id: person.crew ? null : person.id, crew_id: person.crew ? person.id : null }));
}

export async function removeStagePerson(id: string) {
  check(await supabase.from("stage_people").delete().eq("id", id));
}

// ---------- Files: PDF, scripts, documents (photos go through uploadTaskImage) ----------

export const FILE_BUCKET = "task-files";
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export class FileTooBigError extends Error {}

const EXT_MIME: Record<string, string> = {
  pdf: "application/pdf", txt: "text/plain", csv: "text/csv", rtf: "application/rtf",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet", odp: "application/vnd.oasis.opendocument.presentation",
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", zip: "application/zip",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic", heif: "image/heif",
};

/** Photos the browser can shrink go to the pictures; everything else is kept as a file. */
export function isPhoto(f: File) {
  return /^image\/(jpeg|png|webp|gif)$/.test(f.type);
}

export async function uploadTaskFile(task_id: string, stage: StageT | null, item_id: string | null, file: File) {
  if (file.size > MAX_FILE_BYTES) throw new FileTooBigError(file.name);
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(file.name);
  const ext = (m?.[1] ?? "bin").toLowerCase();
  const contentType = EXT_MIME[ext] ?? (file.type || "application/octet-stream");
  const path = `${task_id}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from(FILE_BUCKET).upload(path, file, { contentType, upsert: false });
  if (up.error) throw new Error(up.error.message);
  const r = await supabase.from("task_files").insert({ task_id, stage, item_id, path, name: file.name.slice(0, 200) || "file", size: file.size, mime: contentType });
  if (r.error) {
    await supabase.storage.from(FILE_BUCKET).remove([path]);
    throw new Error(r.error.message);
  }
}

export async function deleteTaskFile(f: TaskFile) {
  check(await supabase.from("task_files").delete().eq("id", f.id));
  await supabase.storage.from(FILE_BUCKET).remove([f.path]);
}

export async function taskFileUrl(f: TaskFile): Promise<string> {
  const r = await supabase.storage.from(FILE_BUCKET).createSignedUrl(f.path, 3600, { download: f.name });
  if (r.error) throw new Error(r.error.message);
  return r.data.signedUrl;
}

// ---------- 2.0: requests, approvals, ideas, team ----------
export const REQUEST_BUCKET = "request-files";

/** A platform manager asks for a video. Files go up first, under the asker's id. */
export async function createRequest(
  v: { brand: Platform; title: string; format: ShowFormat; show_id: string | null; shoot_date: string | null; publish_date: string | null; notes: string },
  files: { script?: File | null; questions?: File | null },
) {
  const uid = (await supabase.auth.getUser()).data.user?.id;
  if (!uid) throw new Error("Not signed in");
  const up = async (f?: File | null) => {
    if (!f) return null;
    if (f.size > 10 * 1024 * 1024) throw new Error("File is over 10 MB");
    const ext = (f.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
    const path = `${uid}/${crypto.randomUUID()}.${ext}`;
    check(await supabase.storage.from(REQUEST_BUCKET).upload(path, f, { contentType: f.type || undefined }));
    return path;
  };
  const script_path = await up(files.script);
  const questions_path = await up(files.questions);
  check(await supabase.from("video_requests").insert({ ...v, script_path, questions_path }));
}

export async function acceptRequest(id: string): Promise<string> {
  const r = check(await supabase.rpc("accept_request", { req: id }));
  return r.data as string;
}

export async function undoRequest(id: string) {
  const r = await supabase.rpc("undo_request", { req: id });
  if (r.error) throw new Error(r.error.message);
}

export async function notNowRequest(id: string) {
  check(await supabase.rpc("not_now_request", { req: id }));
}

export async function requestFileUrl(path: string): Promise<string> {
  const r = await supabase.storage.from(REQUEST_BUCKET).createSignedUrl(path, 3600);
  if (r.error) throw new Error(r.error.message);
  return r.data.signedUrl;
}

/** Galal: yes, or ask for a change (with a note). */
export async function decideStep(step: string, decision: Exclude<Approval, "waiting">, note?: string) {
  check(await supabase.rpc("decide_step", { step, decision, note: note ?? null }));
}

export async function addIdea(text: string) {
  check(await supabase.from("ideas").insert({ text }));
}

export async function deleteIdea(id: string) {
  check(await supabase.from("ideas").delete().eq("id", id));
}

export async function updateProfile(id: string, patch: Partial<{ full_name: string | null; title: string | null; access: Access; platform: Platform | null }>) {
  check(await supabase.from("profiles").update(patch).eq("id", id));
}

export async function updateCrew(id: string, patch: Partial<{ name: string; title: string | null; hiring: boolean }>) {
  check(await supabase.from("crew").update(patch).eq("id", id));
}

// ---------- Suggestions (Galal, Hossieny) ----------

export type SuggestionInput = {
  kind: "note" | "add_step" | "step_people" | "step_date";
  task_id?: string | null;
  show_id?: string | null;
  item_id?: string | null;
  body?: string | null;
  people?: { id: string; crew: boolean }[];
  due_date?: string | null;
};

export async function suggest(v: SuggestionInput) {
  const people = v.people ?? [];
  check(
    await supabase.from("suggestions").insert({
      kind: v.kind,
      task_id: v.task_id ?? null,
      show_id: v.show_id ?? null,
      item_id: v.item_id ?? null,
      body: v.body?.trim() || null,
      profile_ids: people.filter((p) => !p.crew).map((p) => p.id),
      crew_ids: people.filter((p) => p.crew).map((p) => p.id),
      due_date: v.due_date || null,
    }),
  );
}

export async function decideSuggestion(id: string, accept: boolean, reply?: string) {
  check(await supabase.rpc("decide_suggestion", { sid: id, accept, reply: reply ?? null }));
}
