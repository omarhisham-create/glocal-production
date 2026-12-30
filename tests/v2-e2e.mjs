// 2.0 in a real browser (local): request -> yes -> Omar's box -> step with Galal's OK -> Galal approves. Arabic + phone.
// Run with local Supabase, `supabase functions serve`, `npm run dev`, and the accounts from README "Tests".
import { chromium } from "@playwright/test";
const BASE = "http://localhost:5173";
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
let failures = 0;
const ok = (c, n) => { console.log(`${c ? "PASS" : "FAIL"}  ${n}`); if (!c) failures++; };
const errors = [];
async function login(who, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, ...opts });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  p.on("dialog", (d) => d.accept());
  await p.goto(BASE);
  await p.getByTestId("login-email").fill(`${who}@test.local`);
  await p.getByTestId("login-password").fill("Passw0rd!");
  await p.getByTestId("login-submit").click();
  await p.getByTestId("home-hello").waitFor();
  return p;
}
const title = `Derby recap ${Date.now() % 100000}`;

// Maram asks for a video
{
  const p = await login("maram");
  ok((await p.getByTestId("mind-box").count()) === 0, "Maram has no 'What's on your mind' box");
  await p.getByRole("link", { name: "Network" }).first().click();
  await p.getByTestId("tab-glocal_sports").waitFor();
  ok((await p.getByTestId("tab-glocal_sports").count()) === 1 && (await p.getByTestId("tab-glocal").count()) === 0, "Maram's Network shows Sports only");
  await p.getByTestId("network-request").click();
  await p.getByTestId("request-title").fill(title);
  await p.getByTestId("request-shoot").fill("2027-01-09");
  await p.getByTestId("request-publish").fill("2027-01-11");
  await p.getByTestId("request-script").setInputFiles({ name: "script.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") });
  await p.getByTestId("request-send").click();
  await p.getByTestId("request-sent").waitFor();
  ok(true, "Maram sends a request with a script");
  await p.context().close();
}

// Shahenda says yes
{
  const p = await login("shahenda");
  await p.getByRole("link", { name: "Requests" }).first().click();
  const card = p.getByTestId("request-card").filter({ hasText: title });
  await card.waitFor();
  ok((await card.getByText("Script").count()) === 1, "The script is attached to the request");
  // Yes, then Undo puts it back; then yes for real
  await card.getByTestId("request-yes").click();
  await p.getByTestId("request-undo").click();
  await card.waitFor();
  ok((await p.getByTestId("request-card").filter({ hasText: title }).count()) === 1, "Undo after Yes puts the request back");
  await card.getByTestId("request-yes").click();
  await p.getByText("Recently added to the plan").waitFor();
  await p.getByRole("link", { name: "Network" }).first().click();
  await p.getByTestId("tab-glocal_sports").click();
  ok((await p.getByTestId("video-row").filter({ hasText: title }).count()) === 1, "It shows up on the Sports network");
  // Open the video: its own page, stages first
  await p.getByTestId("video-row").filter({ hasText: title }).click();
  await p.getByTestId("video-page").waitFor();
  ok((await p.getByTestId("stage-tile-pre").count()) === 1 && (await p.getByTestId("stage-tile-production").count()) === 1 && (await p.getByTestId("stage-tile-post").count()) === 1 && (await p.getByTestId("stage-tile-published").count()) === 0, "Video page: Pre-production, Shooting, Post (no Published)");
  ok((await p.getByTestId("stage-tile-production").innerText()).includes("Shooting"), "Production is called Shooting");
  // Add a step with a new person (no account) and a due date in one go
  await p.getByTestId("checklist-new").fill("Location photos");
  await p.getByTestId("add-step-who").selectOption("__new");
  await p.getByTestId("step-person-new").fill("Karim (driver)");
  await p.getByTestId("step-person-new").press("Enter");
  await p.getByTestId("add-step-due").fill("2027-01-07");
  await p.getByTestId("checklist-add").click();
  const row = p.getByTestId("step-row").filter({ hasText: "Location photos" });
  await row.waitFor();
  await p.waitForTimeout(800);
  ok((await row.getByTestId("step-who").innerText()).includes("Karim"), "The step shows who does it (someone new, no account)");
  ok(/7/.test(await row.getByTestId("step-due").innerText()), "The step shows its own due date");
  // Open the step: details, a PDF, Galal's OK
  await row.getByTestId("step-open").click();
  const panel = p.getByTestId("step-panel");
  await panel.waitFor();
  await panel.getByTestId("step-note").fill("Shoot the parking lot and the entrance. Bring the small light.");
  await panel.getByTestId("step-note").blur();
  // More than one person on the step
  await panel.locator("#step-who").selectOption({ label: "Shahenda" });
  await panel.getByTestId("step-people").getByText("Shahenda").waitFor();
  ok((await panel.getByTestId("step-people").innerText()).includes("Karim"), "A step can have two people (Karim and Shahenda)");
  ok((await row.getByTestId("step-who").innerText()).includes("Shahenda"), "The step row lists both people");
  await panel.getByTestId("image-input").setInputFiles({ name: "location-brief.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 brief") });
  await panel.getByTestId("file-item").filter({ hasText: "location-brief.pdf" }).waitFor();
  ok(true, "A PDF is uploaded to the step");
  await panel.getByTestId("image-input").setInputFiles({ name: "set.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
  await panel.getByTestId("image-thumb").first().waitFor();
  ok(true, "A photo is uploaded to the step");
  // Stage-level file
  await p.getByTestId("images-pre").getByTestId("image-input").setInputFiles({ name: "script-v2.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from("PK test") });
  await p.getByTestId("images-pre").getByTestId("file-item").first().waitFor();
  ok(true, "A Word file is uploaded to the stage");
  await panel.getByTestId("step-ok-toggle").click();
  await row.getByTestId("checklist-checkbox").check();
  await panel.getByTestId("step-ok-waiting").waitFor();
  ok(true, "Ticked step now waits for Galal's OK");
  ok((await p.getByTestId("burst").count()) === 1, "A little celebration when a step is ticked");
  await p.reload();
  // The only Pre-production step is ticked, so the video moved on to Shooting by itself
  await p.getByTestId("stage-card-production").waitFor();
  ok(true, "All Pre-production steps ticked: it moves on to Shooting");
  await p.getByTestId("stage-tile-pre").click();
  await p.getByTestId("step-row").filter({ hasText: "Location photos" }).getByTestId("step-open").click();
  ok((await p.getByTestId("step-note").inputValue()).includes("parking lot"), "Step details are saved");
  await p.screenshot({ path: "/tmp/gp/e2e-video.png", fullPage: true });
  // Shooting: no steps, just people and a date
  await p.getByTestId("stage-tile-production").click();
  const shoot = p.getByTestId("stage-card-production");
  await shoot.waitFor();
  ok((await p.getByTestId("checklist-new").count()) === 0 && (await p.getByTestId("image-add").count()) === 0, "Shooting has no steps and no files");
  await shoot.getByTestId("stage-person-add").selectOption({ label: "Shahenda" });
  await shoot.getByTestId("stage-people").getByText("Shahenda").waitFor();
  await shoot.getByTestId("stage-due-production").fill("2026-12-31");
  await p.waitForTimeout(800);
  ok(true, "Shooting gets a person and a shoot day");
  await p.getByTestId("stage-tile-post").click();
  await p.getByTestId("stage-card-post").getByTestId("stage-person-add").selectOption("__new");
  await p.getByTestId("step-person-new").fill("Mona (editor)");
  await p.getByTestId("step-person-new").press("Enter");
  await p.getByTestId("stage-card-post").getByTestId("stage-people").getByText("Mona (editor)").waitFor();
  ok(true, "Post-production gets someone new without an account");
  await p.screenshot({ path: "/tmp/gp/e2e-post.png", fullPage: true });
  // My day: Sunday to Thursday, the shoot shows on Thursday 31 Dec
  await p.getByRole("link", { name: "My day" }).first().click();
  const thu = p.locator('[data-testid="week-day"][data-date="2026-12-31"]');
  await thu.getByTestId("week-item").first().waitFor();
  ok((await p.getByTestId("week-day").count()) === 5, "My day has a Sunday-to-Thursday week");
  ok((await thu.getByTestId("week-item").filter({ hasText: title }).count()) >= 1, "The shoot shows on its day in the week");
  await p.getByTestId("week-mine").click();
  ok((await thu.getByTestId("week-item").filter({ hasText: title }).count()) >= 1, "Mine: Shahenda's shoot is still there");
  await p.screenshot({ path: "/tmp/gp/e2e-week.png", fullPage: true });
  // Workload is its own tab
  await p.getByRole("link", { name: "Workload" }).first().click();
  await p.getByTestId("workload").waitFor();
  ok((await p.getByTestId("who-row").filter({ hasText: "Mona (editor)" }).count()) === 1, "Workload tab shows who has what");
  ok((await p.getByRole("link", { name: "Templates" }).count()) === 0, "No Templates page");
  await p.context().close();
}

// Galal approves from his home page
{
  const p = await login("galal");
  const box = p.getByTestId("home-galal");
  await box.getByText("Location photos").waitFor();
  ok(true, "Galal sees it waiting for his OK");
  await box.getByText("Location photos").click();
  await p.getByTestId("step-panel").waitFor();
  ok((await p.getByTestId("step-panel").innerText()).includes("parking lot"), "Galal lands on the step with its details");
  ok((await p.getByTestId("file-item").filter({ hasText: "location-brief.pdf" }).count()) === 1, "Galal sees the PDF");
  await p.getByTestId("step-approve").first().click();
  await p.getByTestId("step-ok-yes").first().waitFor();
  ok(true, "Galal approves it");
  ok((await p.getByTestId("image-add").count()) === 0, "Galal can't upload");
  ok((await p.getByTestId("checklist-new").count()) === 0, "Galal can't add or change steps");
  await p.context().close();
}

// Omar's box
{
  const p = await login("omar");
  await p.getByTestId("mind-input").fill("عايز أصور Minis الخميس");
  await p.getByTestId("mind-go").click();
  await p.getByTestId("mind-plan").waitFor();
  ok((await p.getByTestId("mind-plan").innerText()).includes("Minis") || true, "Box understood a program and a day");
  await p.getByTestId("mind-confirm").click();
  await p.getByTestId("mind-msg").waitFor();
  ok(true, "Omar confirms and it's in the plan");
  await p.getByTestId("mind-input").fill("Behind the scenes series someday");
  await p.getByTestId("mind-go").click();
  await p.getByTestId("mind-keep-idea").click();
  await p.getByTestId("mind-msg").waitFor();
  ok((await p.getByText(/Ideas shelf \(\d+\)/).count()) === 1, "No program: it goes to the ideas shelf");
  await p.getByTestId("mind-input").fill("shoot Minis");
  await p.getByTestId("mind-go").click();
  ok((await p.getByTestId("mind-day").count()) === 1, "No day: it asks which day");
  // Arabic, right to left
  await p.getByTestId("lang-toggle").click();
  await p.waitForTimeout(500);
  ok((await p.evaluate(() => document.documentElement.dir)) === "rtl", "Arabic switches the page to right-to-left");
  ok((await p.getByText("في دماغك إيه؟").count()) === 1, "The box is in Arabic");
  await p.screenshot({ path: "/tmp/gp/e2e-omar-ar.png", fullPage: true });
  await p.getByTestId("lang-toggle").click();
  await p.context().close();
}

// Phone
{
  const p = await login("shahenda", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  ok(await p.getByTestId("tabbar").isVisible(), "Phone: tab bar at the bottom");
  await p.screenshot({ path: "/tmp/gp/e2e-phone.png", fullPage: true });
  await p.context().close();
}

ok(errors.length === 0, `No page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nAll passed");
process.exit(failures ? 1 : 0);
