// Permission tests against a running Supabase (local by default).
// Run: node tests/permissions.test.mjs
// Needs SUPABASE_URL, SUPABASE_ANON_KEY and test accounts (see README "Testing").
import { createClient } from "@supabase/supabase-js";

const URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const KEY = process.env.SUPABASE_ANON_KEY;
const PW = process.env.TEST_PASSWORD ?? "Passw0rd!";
const ADMIN = process.env.TEST_ADMIN ?? "omar@test.local";
const EDITOR = process.env.TEST_EDITOR ?? "editor@test.local";
const VIEWER = process.env.TEST_VIEWER ?? "viewer@test.local";

let failures = 0;
const ok = (cond, name) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
};

async function as(email, password = PW) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  return c;
}

const anon = createClient(URL, KEY, { auth: { persistSession: false } });
const admin = await as(ADMIN);
const editor = await as(EDITOR);
const viewer = await as(VIEWER);
const editorId = (await editor.auth.getUser()).data.user.id;
const viewerId = (await viewer.auth.getUser()).data.user.id;
const adminId = (await admin.auth.getUser()).data.user.id;

// Setup: make sure EDITOR has the editor role (admin sets it).
{
  const r = await admin.from("profiles").update({ role: "editor" }).eq("id", editorId).select();
  ok(!r.error && r.data.length === 1, "admin can change a role");
}

// Logged out sees nothing
{
  const r = await anon.from("tasks").select("id");
  ok(r.error || r.data.length === 0, "logged-out user cannot read tasks");
}

// Viewer
{
  const tasks = await viewer.from("tasks").select("id, title, status, checklist_items(id, done)");
  ok(!tasks.error && tasks.data.length > 0, "viewer can read tasks");
  const t = tasks.data[0];
  const up = await viewer.from("tasks").update({ status: "done" }).eq("id", t.id).select();
  ok(up.data?.length === 0 || up.error, "viewer cannot move a task");
  const ins = await viewer.from("tasks").insert({ title: "hack", brand: "general" }).select();
  ok(!!ins.error, "viewer cannot create a task");
  const del = await viewer.from("tasks").delete().eq("id", t.id).select();
  ok(del.data?.length === 0 || del.error, "viewer cannot delete a task");
  const item = tasks.data.find((x) => x.checklist_items.length)?.checklist_items[0];
  const tick = await viewer.from("checklist_items").update({ done: !item.done }).eq("id", item.id).select();
  ok(tick.data?.length === 0 || tick.error, "viewer cannot tick a checklist item");
  const addItem = await viewer.from("checklist_items").insert({ task_id: t.id, text: "x" }).select();
  ok(!!addItem.error, "viewer cannot add a checklist item");
  const sh = await viewer.from("shows").insert({ name: "x", brand: "glocal", format: "short" }).select();
  ok(!!sh.error, "viewer cannot create a show");
  const role = await viewer.from("profiles").update({ role: "admin" }).eq("id", viewerId).select();
  ok(!!role.error, "viewer cannot make themselves admin");
  const lang = await viewer.from("profiles").update({ language: "ar" }).eq("id", viewerId).select();
  ok(!lang.error && lang.data[0].language === "ar", "viewer can save their own language");
  await viewer.from("profiles").update({ language: "en" }).eq("id", viewerId);
  const other = await viewer.from("profiles").update({ language: "ar" }).eq("id", adminId).select();
  ok(other.data?.length === 0 || other.error, "viewer cannot edit someone else's profile");
  const fn = await viewer.functions.invoke("admin-users", { body: { action: "create", email: "x@test.local", role: "admin", password: "12345678" } });
  ok(!!fn.error, "viewer cannot add users");
  // Verify nothing changed
  const again = await viewer.from("tasks").select("id, status").eq("id", t.id).single();
  ok(again.data.status === t.status, "task unchanged after viewer attempts");
}

// Editor
{
  const ins = await editor.from("tasks").insert({ title: "Editor test task", brand: "glocal" }).select().single();
  ok(!ins.error, "editor can create a task");
  const id = ins.data.id;
  const ts = await editor.from("tasks").update({ created_at: "2000-01-01" }).eq("id", id).select();
  ok(!!ts.error, "editor cannot edit timestamps");
  const mv = await editor.from("tasks").update({ status: "in_progress" }).eq("id", id).select().single();
  ok(!mv.error && mv.data.status === "in_progress", "editor can move a task");
  const it = await editor.from("checklist_items").insert({ task_id: id, text: "step", position: 0 }).select().single();
  ok(!it.error, "editor can add a checklist item");
  const tk = await editor.from("checklist_items").update({ done: true }).eq("id", it.data.id).select().single();
  ok(!tk.error && tk.data.done === true, "editor can tick a checklist item");
  const del = await editor.from("tasks").delete().eq("id", id).select();
  ok(!del.error && del.data.length === 1, "editor can delete a task");
  const left = await admin.from("checklist_items").select("id").eq("id", it.data.id);
  ok(left.data.length === 0, "deleting a task deletes its checklist");
  const sh = await editor.from("shows").insert({ name: "Editor show", brand: "glocal_plus", format: "long" }).select().single();
  ok(!sh.error, "editor can create a show");
  const shd = await editor.from("shows").delete().eq("id", sh.data.id).select();
  ok(!shd.error && shd.data.length === 1, "editor can delete a show");
  const role = await editor.from("profiles").update({ role: "admin" }).eq("id", editorId).select();
  ok(!!role.error, "editor cannot change roles");
  const fn = await editor.functions.invoke("admin-users", { body: { action: "create", email: "x@test.local", role: "admin", password: "12345678" } });
  ok(!!fn.error, "editor cannot add users");
}

// Admin user management
{
  const email = `temp${Date.now()}@test.local`;
  const c = await admin.functions.invoke("admin-users", { body: { action: "create", email, role: "editor", password: "TempPass123" } });
  ok(!c.error && c.data?.ok, "admin can add a user with a temporary password");
  const p = await admin.from("profiles").select("id, role").eq("email", email).single();
  ok(p.data?.role === "editor", "new user gets the role the admin chose");
  const newbie = await as(email, "TempPass123").catch(() => null);
  ok(!!newbie, "new user can sign in with the temporary password");
  const rm = await admin.functions.invoke("admin-users", { body: { action: "remove", user_id: p.data.id } });
  ok(!rm.error && rm.data?.ok, "admin can remove a user");
  const gone = await admin.from("profiles").select("id").eq("id", p.data.id);
  ok(gone.data.length === 0, "removed user's profile is gone");
  const self = await admin.from("profiles").update({ role: "viewer" }).eq("id", adminId).select();
  ok(!!self.error, "the last admin cannot be demoted");
  const signup = await anon.auth.signUp({ email: `public${Date.now()}@test.local`, password: "Whatever123" });
  ok(!!signup.error, "public sign-up is disabled");
}

console.log(failures ? `\n${failures} FAILED` : "\nAll permission tests passed");
process.exit(failures ? 1 : 0);
