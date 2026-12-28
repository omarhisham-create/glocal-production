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

// Planner details: stages, priority, dates, notes, links, people
{
  const { data: t } = await admin.from("tasks").select("id").limit(1).single();
  const vUp = await viewer.from("tasks").update({ stage: "post", priority: "now", due_date: "2030-01-01", notes: "x" }).eq("id", t.id).select();
  ok(vUp.data?.length === 0 || vUp.error, "viewer cannot change stage, priority, due date or notes");
  const vLink = await viewer.from("task_links").insert({ task_id: t.id, url: "https://example.com" }).select();
  ok(!!vLink.error, "viewer cannot add a link");
  const vPerson = await viewer.from("task_assignees").insert({ task_id: t.id, profile_id: viewerId }).select();
  ok(!!vPerson.error, "viewer cannot put people on a task");

  const eUp = await editor.from("tasks").update({ stage: "production", priority: "now", due_date: "2030-01-02", pre_due: "2029-12-30", notes: "Tone: warm" }).eq("id", t.id).select().single();
  ok(!eUp.error && eUp.data.stage === "production" && eUp.data.due_date === "2030-01-02", "editor can set stage, priority, due date and notes");
  const bad = await editor.from("task_links").insert({ task_id: t.id, url: "javascript:alert(1)" }).select();
  ok(!!bad.error, "links must be http(s)");
  const eLink = await editor.from("task_links").insert({ task_id: t.id, url: "https://youtube.com/watch?v=1", position: 0 }).select().single();
  ok(!eLink.error, "editor can add a link");
  const ePerson = await editor.from("task_assignees").insert({ task_id: t.id, profile_id: viewerId }).select();
  ok(!ePerson.error, "editor can put someone on a task");
  const vRead = await viewer.from("tasks").select("id, notes, task_links(url), task_assignees(profile_id)").eq("id", t.id).single();
  ok(vRead.data?.task_links.length === 1 && vRead.data.task_assignees.length === 1 && vRead.data.notes === "Tone: warm", "viewer can read links, people and notes");
  const vDelLink = await viewer.from("task_links").delete().eq("id", eLink.data.id).select();
  ok(vDelLink.data?.length === 0 || vDelLink.error, "viewer cannot delete a link");
  const step = await editor.from("checklist_items").insert({ task_id: t.id, text: "Rough cut", position: 99, stage: "post" }).select().single();
  ok(!step.error && step.data.stage === "post", "editor can add a step to a stage");
  const anonLinks = await anon.from("task_links").select("id");
  ok(anonLinks.error || anonLinks.data.length === 0, "logged-out user cannot read links");
  await editor.from("checklist_items").delete().eq("id", step.data.id);
  await editor.from("task_links").delete().eq("id", eLink.data.id);
  await editor.from("task_assignees").delete().eq("task_id", t.id).eq("profile_id", viewerId);
  await editor.from("tasks").update({ stage: "pre", priority: "soon", due_date: null, pre_due: null, notes: "" }).eq("id", t.id);
}

// People without an account (crew) and a person per step
{
  const { data: t } = await admin.from("tasks").select("id").limit(1).single();
  const vCrew = await viewer.from("crew").insert({ name: "Viewer Freelancer" }).select();
  ok(!!vCrew.error, "viewer cannot add someone without an account");
  const crew = await editor.from("crew").insert({ name: "Ahmed (camera)" }).select().single();
  ok(!crew.error, "editor can add someone without an account");
  const dup = await editor.from("crew").insert({ name: "  ahmed (CAMERA) " }).select();
  ok(!!dup.error, "the same name can't be added twice");
  const vTc = await viewer.from("task_crew").insert({ task_id: t.id, crew_id: crew.data.id }).select();
  ok(!!vTc.error, "viewer cannot put crew on a task");
  const eTc = await editor.from("task_crew").insert({ task_id: t.id, crew_id: crew.data.id }).select();
  ok(!eTc.error, "editor can put crew on a task");
  const step = await editor.from("checklist_items").insert({ task_id: t.id, text: "Shoot B-roll", position: 98, stage: "production", assignee_crew_id: crew.data.id }).select().single();
  ok(!step.error && step.data.assignee_crew_id === crew.data.id, "editor can give a step to a crew member");
  const both = await editor.from("checklist_items").update({ assignee_profile_id: viewerId }).eq("id", step.data.id).select();
  ok(!!both.error, "a step can't have two people");
  const eDate = await editor.from("checklist_items").update({ due_date: "2030-01-05" }).eq("id", step.data.id).select().single();
  ok(!eDate.error && eDate.data.due_date === "2030-01-05", "editor can give a step a date");
  const vDate = await viewer.from("checklist_items").update({ due_date: "2030-02-01" }).eq("id", step.data.id).select();
  ok(vDate.data?.length === 0 || vDate.error, "viewer cannot change a step date");
  const vStep = await viewer.from("checklist_items").update({ assignee_crew_id: null }).eq("id", step.data.id).select();
  ok(vStep.data?.length === 0 || vStep.error, "viewer cannot reassign a step");
  const vRead = await viewer.from("tasks").select("id, task_crew(crew_id), checklist_items(assignee_crew_id)").eq("id", t.id).single();
  ok(vRead.data?.task_crew.length === 1 && vRead.data.checklist_items.some((i) => i.assignee_crew_id === crew.data.id), "viewer can see crew on tasks and steps");
  const anonCrew = await anon.from("crew").select("id");
  ok(anonCrew.error || anonCrew.data.length === 0, "logged-out user cannot read crew");
  const vDel = await viewer.from("crew").delete().eq("id", crew.data.id).select();
  ok(vDel.data?.length === 0 || vDel.error, "viewer cannot remove crew");
  const eDel = await editor.from("crew").delete().eq("id", crew.data.id).select();
  const after = await admin.from("checklist_items").select("assignee_crew_id").eq("id", step.data.id).single();
  const tcAfter = await admin.from("task_crew").select("crew_id").eq("task_id", t.id);
  ok(!eDel.error && after.data.assignee_crew_id === null && tcAfter.data.length === 0, "removing crew takes them off tasks and steps");
  await editor.from("checklist_items").delete().eq("id", step.data.id);
}

// Templates: everyone reads, only Admins change them; template step dates follow the due date
{
  const vRead = await viewer.from("task_templates").select("id, name, template_steps(id)");
  ok(!vRead.error && vRead.data.length >= 2, "viewer can read templates");
  const eNew = await editor.from("task_templates").insert({ name: "Editor template" }).select();
  ok(!!eNew.error, "editor cannot add a template");
  const tpl = vRead.data[0];
  const eUp = await editor.from("task_templates").update({ name: "Hacked" }).eq("id", tpl.id).select();
  ok(eUp.data?.length === 0 || eUp.error, "editor cannot rename a template");
  const eStep = await editor.from("template_steps").insert({ template_id: tpl.id, stage: "pre", text: "x" }).select();
  ok(!!eStep.error, "editor cannot add template steps");
  const aNew = await admin.from("task_templates").insert({ name: "Admin test template" }).select().single();
  const aStep = await admin.from("template_steps").insert({ template_id: aNew.data.id, stage: "post", text: "Edit", days_before_due: 2 }).select().single();
  ok(!aNew.error && !aStep.error, "admin can add templates and steps");
  const bad = await admin.from("template_steps").insert({ template_id: aNew.data.id, stage: "published", text: "x" }).select();
  ok(!!bad.error, "template steps can't be in Published");
  await admin.from("task_templates").delete().eq("id", aNew.data.id);
  const gone = await admin.from("template_steps").select("id").eq("id", aStep.data.id);
  ok(gone.data.length === 0, "deleting a template removes its steps");

  const task = await editor.from("tasks").insert({ title: "Template date test", brand: "glocal", due_date: "2030-03-10" }).select().single();
  const st = await editor.from("checklist_items").insert({ task_id: task.data.id, text: "Rough cut", stage: "post", position: 0, days_before_due: 3, due_date: "2030-03-07" }).select().single();
  const manual = await editor.from("checklist_items").insert({ task_id: task.data.id, text: "Fixed", stage: "post", position: 1, due_date: "2030-03-01" }).select().single();
  await editor.from("tasks").update({ due_date: "2030-03-20" }).eq("id", task.data.id);
  const after = await editor.from("checklist_items").select("id, due_date").in("id", [st.data.id, manual.data.id]);
  const byId = Object.fromEntries(after.data.map((r) => [r.id, r.due_date]));
  ok(byId[st.data.id] === "2030-03-17" && byId[manual.data.id] === "2030-03-01", "moving the due date moves template step dates, not hand-picked ones");
  await editor.from("tasks").delete().eq("id", task.data.id);
}

// Pictures: team sees them, only Admins/Editors add or remove them
{
  const { data: t } = await admin.from("tasks").select("id").limit(1).single();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAEAAAAAoCAIAAADBrGu+AAAAS0lEQVR4nO3PQQ3AIADAQMAyKhGBl4ngcVnSU9DOfe74s6UDXjWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgfRWwAmnB1FltAAAAAElFTkSuQmCC", "base64");
  const vPath = `${t.id}/${crypto.randomUUID()}.png`;
  const vUp = await viewer.storage.from("task-images").upload(vPath, png, { contentType: "image/png" });
  ok(!!vUp.error, "viewer cannot upload a picture");
  const vRow = await viewer.from("task_images").insert({ task_id: t.id, stage: "pre", path: vPath }).select();
  ok(!!vRow.error, "viewer cannot add a picture to a task");
  const path = `${t.id}/${crypto.randomUUID()}.png`;
  const eUp = await editor.storage.from("task-images").upload(path, png, { contentType: "image/png" });
  ok(!eUp.error, "editor can upload a picture");
  const wrong = await editor.from("task_images").insert({ task_id: t.id, stage: "pre", path: `${crypto.randomUUID()}/${crypto.randomUUID()}.png` }).select();
  ok(!!wrong.error, "a picture's file must sit under its own task");
  const eRow = await editor.from("task_images").insert({ task_id: t.id, stage: "pre", path }).select().single();
  ok(!eRow.error, "editor can add a picture to a task");
  const exe = await editor.storage.from("task-images").upload(`${t.id}/${crypto.randomUUID()}.png`, Buffer.from("<script>"), { contentType: "text/html" });
  ok(!!exe.error, "only image files can be uploaded");
  const vRead = await viewer.from("task_images").select("path").eq("id", eRow.data.id).single();
  const vUrl = await viewer.storage.from("task-images").createSignedUrl(path, 60);
  ok(!vRead.error && !vUrl.error && !!vUrl.data?.signedUrl, "viewer can see pictures");
  const aUrl = await anon.storage.from("task-images").createSignedUrl(path, 60);
  const aRow = await anon.from("task_images").select("id");
  ok(!!aUrl.error && (aRow.error || aRow.data.length === 0), "logged-out user cannot see pictures");
  const vDel = await viewer.from("task_images").delete().eq("id", eRow.data.id).select();
  ok(vDel.data?.length === 0 || vDel.error, "viewer cannot remove a picture");
  await editor.from("task_images").delete().eq("id", eRow.data.id);
  const eRm = await editor.storage.from("task-images").remove([path]);
  ok(!eRm.error && eRm.data.length === 1, "editor can remove a picture file");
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
