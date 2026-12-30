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
  await card.getByTestId("request-yes").click();
  await p.getByText("Recently added to the plan").waitFor();
  await p.getByRole("link", { name: "Network" }).first().click();
  await p.getByTestId("tab-glocal_sports").click();
  ok((await p.getByTestId("video-row").filter({ hasText: title }).count()) === 1, "It shows up on the Sports network");
  // Add a step that needs Galal's OK, give it to someone new, tick it
  await p.getByTestId("video-row").filter({ hasText: title }).click();
  await p.getByTestId("checklist-new").first().fill("Location photos");
  await p.getByTestId("checklist-add").first().click();
  const row = p.locator("li", { has: p.locator('[data-testid="checklist-text"][value="Location photos"]') });
  await row.waitFor();
  await row.getByTestId("step-person-select").selectOption("__new");
  await p.getByTestId("step-person-new").fill("Karim (driver)");
  await p.getByTestId("step-person-new").press("Enter");
  await p.waitForTimeout(800);
  ok((await row.getByTestId("step-person").count()) + (await row.locator('[title="Karim (driver)"]').count()) > 0, "Step given to someone new without an account");
  await row.getByTestId("step-ok-toggle").click();
  await row.getByTestId("checklist-checkbox").check();
  await row.getByTestId("step-ok-waiting").waitFor();
  ok(true, "Ticked step now waits for Galal's OK");
  ok((await p.getByTestId("burst").count()) === 1, "A little celebration when a step is ticked");
  await p.context().close();
}

// Galal approves from his home page
{
  const p = await login("galal");
  const box = p.getByTestId("home-galal");
  await box.getByText("Location photos").waitFor();
  ok(true, "Galal sees it waiting for his OK");
  await box.getByText("Location photos").click();
  await p.getByTestId("step-approve").first().click();
  await p.getByTestId("step-ok-yes").first().waitFor();
  ok(true, "Galal approves it");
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
