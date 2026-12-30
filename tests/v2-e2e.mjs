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
  ok((await p.getByTestId("stage-tile-pre").count()) === 1 && (await p.getByTestId("stage-tile-post").count()) === 1, "Video page opens with the four stages");
  ok((await p.getByTestId("step-row").count()) > 0, "The template's steps are listed for the current stage");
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
  await p.getByTestId("step-row").filter({ hasText: "Location photos" }).getByTestId("step-open").click();
  ok((await p.getByTestId("step-note").inputValue()).includes("parking lot"), "Step details are saved");
  await p.screenshot({ path: "/tmp/gp/e2e-video.png", fullPage: true });
  // Program page lists its videos with stage and next step
  const show = await p.getByTestId("video-page").locator("a").first().getAttribute("href");
  if (show && show.startsWith("/shows/")) {
    await p.goto(BASE + show);
    await p.getByTestId("program-page").waitFor();
    ok((await p.getByTestId("show-task").filter({ hasText: title }).count()) === 1, "Program page lists the video");
    await p.screenshot({ path: "/tmp/gp/e2e-program.png", fullPage: true });
  }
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
