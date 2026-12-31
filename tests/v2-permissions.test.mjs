// 2.0 permission tests against local Supabase: platform managers, requests, Galal's OK, ideas, team.
// Run: SUPABASE_ANON_KEY=... node tests/v2-permissions.test.mjs  (accounts: see README "Tests")
import { createClient } from "@supabase/supabase-js";

const URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const KEY = process.env.SUPABASE_ANON_KEY;
const PW = process.env.TEST_PASSWORD ?? "Passw0rd!";
let failures = 0;
const ok = (c, n) => { console.log(`${c ? "PASS" : "FAIL"}  ${n}`); if (!c) failures++; };
async function as(email) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: PW });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  return c;
}
const omar = await as("omar@test.local");
const shahenda = await as("shahenda@test.local");
const galal = await as("galal@test.local");
const hossieny = await as("hossieny@test.local");
const maram = await as("maram@test.local");
const sherif = await as("sherif@test.local");
const id = async (c) => (await c.auth.getUser()).data.user.id;
const maramId = await id(maram);

// Platform managers see their platform only
{
  const all = await omar.from("tasks").select("id, brand");
  const brands = new Set(all.data.map((x) => x.brand));
  ok(brands.size > 1, "Omar sees tasks on several platforms");
  const m = await maram.from("tasks").select("id, brand");
  ok(!m.error && m.data.every((x) => x.brand === "glocal_sports"), "Maram sees Sports tasks only");
  const ms = await maram.from("shows").select("brand");
  ok(ms.data.every((x) => x.brand === "glocal_sports"), "Maram sees Sports programs only");
  const other = all.data.find((x) => x.brand !== "glocal_sports");
  const ci = await maram.from("checklist_items").select("id").eq("task_id", other.id);
  ok(ci.data.length === 0, "Maram can't read steps of another platform");
  const h = await hossieny.from("tasks").select("id");
  ok(h.data.length === all.data.length, "Hossieny sees everything");
  const up = await maram.from("tasks").update({ title: "x" }).eq("id", m.data[0]?.id ?? other.id).select();
  ok(up.error || up.data.length === 0, "Maram can't change the plan");
}

// Requests
let reqId;
{
  const bad = await maram.from("video_requests").insert({ brand: "glocal_plus", title: "Wrong platform", format: "short" });
  ok(!!bad.error, "Maram can't ask for a Plus video");
  const r = await maram.from("video_requests").insert({ brand: "glocal_sports", title: "Match-day reel", format: "short", shoot_date: "2027-01-04", publish_date: "2027-01-05" }).select().single();
  ok(!r.error && r.data.status === "waiting" && r.data.requested_by === maramId, "Maram asks for a Sports video");
  reqId = r.data.id;
  const sneaky = await maram.from("video_requests").insert({ brand: "glocal_sports", title: "x", format: "short", status: "accepted" });
  ok(!!sneaky.error, "Maram can't send a request as already accepted");
  const s = await sherif.from("video_requests").select("id").eq("id", reqId);
  ok(s.data.length === 0, "Omar Sherif can't see Sports requests");
  const g = await galal.from("video_requests").select("id").eq("id", reqId);
  ok(g.data.length === 1, "Galal sees the request");
  const ga = await galal.rpc("accept_request", { req: reqId });
  ok(!!ga.error, "Galal can't say yes to a request");
  const ma = await maram.rpc("accept_request", { req: reqId });
  ok(!!ma.error, "Maram can't approve her own request");
  const nn = await shahenda.rpc("not_now_request", { req: reqId });
  const after = await shahenda.from("video_requests").select("status, back_on").eq("id", reqId).single();
  ok(!nn.error && after.data.status === "not_now" && after.data.back_on, "Shahenda: Not now sets a date to come back");
  const yes = await shahenda.rpc("accept_request", { req: reqId });
  ok(!yes.error && typeof yes.data === "string", "Shahenda says yes: a task is made");
  const task = await maram.from("tasks").select("title, brand, production_due, due_date").eq("id", yes.data).single();
  ok(task.data?.title === "Match-day reel" && task.data.production_due === "2027-01-04" && task.data.due_date === "2027-01-05", "Maram sees the new video with her dates");
  const again = await omar.rpc("accept_request", { req: reqId });
  ok(!!again.error, "A request can't be accepted twice");
}

// Request files
const FILE = `s-${Date.now()}.txt`;
{
  const blob = new Blob(["script"], { type: "text/plain" });
  const mine = await maram.storage.from("request-files").upload(`${maramId}/${FILE}`, blob);
  ok(!mine.error, "Maram uploads a script to her own folder");
  const notMine = await maram.storage.from("request-files").upload(`${await id(sherif)}/s.txt`, blob);
  ok(!!notMine.error, "Maram can't upload into someone else's folder");
  const sh = await shahenda.storage.from("request-files").download(`${maramId}/${FILE}`);
  ok(!sh.error, "Shahenda can open Maram's script");
  const os = await sherif.storage.from("request-files").download(`${maramId}/${FILE}`);
  ok(!!os.error, "Omar Sherif can't open Maram's script");
}

// Galal's OK on a step
{
  const t = (await shahenda.from("tasks").select("id").limit(1).single()).data;
  const s = await shahenda.from("checklist_items").insert({ task_id: t.id, text: "Studio setup", position: 99, stage: "pre", needs_approval: true }).select().single();
  ok(!s.error && s.data.approval === null, "Shahenda adds a step that needs Galal's OK");
  const tick = await shahenda.from("checklist_items").update({ done: true }).eq("id", s.data.id).select("approval").single();
  ok(tick.data?.approval === "waiting", "Ticking it asks Galal");
  const selfOk = await shahenda.from("checklist_items").update({ approval: "yes" }).eq("id", s.data.id).select();
  ok(!!selfOk.error, "Shahenda can't approve it herself");
  const sd = await shahenda.rpc("decide_step", { step: s.data.id, decision: "yes" });
  ok(!!sd.error, "Shahenda can't use the approve button");
  const hd = await hossieny.rpc("decide_step", { step: s.data.id, decision: "yes" });
  ok(!!hd.error, "Hossieny can't approve");
  const gt = await galal.from("checklist_items").update({ done: false }).eq("id", s.data.id).select();
  ok(gt.error || gt.data.length === 0, "Galal can't tick steps");
  const ch = await galal.rpc("decide_step", { step: s.data.id, decision: "change", note: "Blue backdrop please" });
  const c1 = (await shahenda.from("checklist_items").select("approval, approval_note").eq("id", s.data.id).single()).data;
  ok(!ch.error && c1.approval === "change" && c1.approval_note === "Blue backdrop please", "Galal asks for a change with a note");
  await shahenda.from("checklist_items").update({ done: false }).eq("id", s.data.id);
  await shahenda.from("checklist_items").update({ done: true }).eq("id", s.data.id);
  const gy = await galal.rpc("decide_step", { step: s.data.id, decision: "yes" });
  const c2 = (await omar.from("checklist_items").select("approval").eq("id", s.data.id).single()).data;
  ok(!gy.error && c2.approval === "yes", "Re-ticked, Galal approves");
  await shahenda.from("checklist_items").delete().eq("id", s.data.id);
}

// Ideas shelf: Omar only
{
  const a = await omar.from("ideas").insert({ text: "Behind-the-scenes reel" }).select().single();
  ok(!a.error, "Omar keeps an idea");
  const s = await shahenda.from("ideas").select("id");
  ok(s.data.length === 0, "Shahenda can't see Omar's ideas");
  const si = await shahenda.from("ideas").insert({ text: "x" });
  ok(!!si.error, "Shahenda can't add to Omar's ideas");
  await omar.from("ideas").delete().eq("id", a.data.id);
}

// Who's who: only the admin changes it
{
  const gId = await id(galal);
  const self = await galal.from("profiles").update({ access: "admin" }).eq("id", gId).select();
  ok(!!self.error || self.data.length === 0, "Galal can't make himself admin");
  const t = await galal.from("profiles").update({ title: "Boss" }).eq("id", gId).select();
  ok(!!t.error || t.data.length === 0, "Galal can't change his own title");
  const o = await omar.from("profiles").update({ title: "Manager", access: "approve" }).eq("id", gId).select("role, access").single();
  ok(!o.error && o.data.role === "viewer" && o.data.access === "approve", "Omar sets Galal's title and access");
  const head = await omar.from("profiles").update({ access: "head" }).eq("id", gId).select();
  ok(!!head.error, "A platform manager needs a platform");
  const oid = await id(omar);
  const demote = await omar.from("profiles").update({ access: "edit" }).eq("id", oid).select();
  ok(!!demote.error, "The last admin can't demote himself");
}

// Level 3: suggestions
{
  const step = (await omar.from("checklist_items").select("id, task_id, tasks!inner(brand)").eq("tasks.brand", "glocal").limit(1)).data[0];
  const task = { id: step.task_id };
  const g = await galal.from("suggestions").insert({ kind: "note", task_id: task.id, body: "perm test note" }).select().single();
  ok(!g.error, "Galal can suggest");
  const h = await hossieny.from("suggestions").insert({ kind: "step_date", item_id: step?.id, due_date: "2027-02-02" }).select().single();
  ok(!h.error && h.data.task_id === task.id, "Hossieny can suggest a date on a step (video filled in)");
  const m = await maram.from("suggestions").insert({ kind: "note", task_id: task.id, body: "x" });
  ok(!!m.error, "Maram can't suggest");
  const s = await shahenda.from("suggestions").insert({ kind: "note", task_id: task.id, body: "x" });
  ok(!!s.error, "Shahenda edits directly, no suggestions");
  const fake = await galal.from("suggestions").insert({ kind: "note", task_id: task.id, body: "x", by: maramId });
  ok(!!fake.error, "Galal can't suggest in someone else's name");
  const hs = await hossieny.from("suggestions").select("id, by");
  ok(hs.data.every((x) => x.by === h.data.by), "Hossieny only sees his own suggestions");
  const ms = await maram.from("suggestions").select("id");
  ok(ms.data.length === 0, "Maram sees no suggestions");
  const os = await omar.from("suggestions").select("id");
  ok(os.data.some((x) => x.id === g.data.id) && os.data.some((x) => x.id === h.data.id), "Omar sees everyone's suggestions");
  const gd = await galal.rpc("decide_suggestion", { sid: g.data.id, accept: true });
  ok(!!gd.error, "Galal can't accept his own suggestion");
  const gu = await galal.from("suggestions").update({ status: "accepted" }).eq("id", g.data.id).select();
  ok(gu.error || gu.data.length === 0, "Galal can't mark it accepted himself");
  const sd = await shahenda.rpc("decide_suggestion", { sid: h.data.id, accept: true });
  const after = (await omar.from("checklist_items").select("due_date").eq("id", step.id).single()).data;
  ok(!sd.error && after.due_date === "2027-02-02", "Shahenda accepts: the step's date changes");
  const again = await omar.rpc("decide_suggestion", { sid: h.data.id, accept: false });
  ok(!!again.error, "A decided suggestion can't be decided again");
  const od = await omar.rpc("decide_suggestion", { sid: g.data.id, accept: false, reply: "not now" });
  const gs = (await galal.from("suggestions").select("status, reply").eq("id", g.data.id).single()).data;
  ok(!od.error && gs.status === "declined" && gs.reply === "not now", "Omar says no thanks and Galal sees why");
}

console.log(failures ? `\n${failures} FAILED` : "\nAll passed");
process.exit(failures ? 1 : 0);
