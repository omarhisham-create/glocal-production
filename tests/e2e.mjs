// End-to-end check in a real browser. Run with the app on BASE_URL and a freshly reset
// local database with the three test users (see README "Tests").
// node tests/e2e.mjs   (CHROME=/path/to/chrome to use an installed Chrome)
import { chromium, devices } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const PW = process.env.TEST_PASSWORD ?? "Passw0rd!";
const SHOTS = process.env.SHOTS ?? "/tmp/shots";
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
let failures = 0;
const ok = (c, n) => {
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
  if (!c) failures++;
};

async function login(ctx, email) {
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => {
    console.log("  page error:", e.message);
    failures++;
  });
  await page.goto(BASE);
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(PW);
  await page.getByTestId("login-submit").click();
  await page.getByTestId("focus-headline").waitFor({ timeout: 15000 });
  if ((await page.locator("html").getAttribute("lang")) === "ar") {
    await page.getByTestId("lang-toggle").click();
    await page.waitForTimeout(300);
  }
  return page;
}

const settle = (page, ms = 500) => page.waitForTimeout(ms);
const tile = (page, title) => page.locator(`[data-testid=tile][data-task-title="${title}"]`);
const station = (page, s) => page.getByTestId(`station-${s}`);
const goLine = async (page) => {
  await page.getByRole("link", { name: "Production line" }).first().click();
  await page.getByTestId("station-pre").or(page.getByTestId("mobile-station-pre")).first().waitFor();
  await settle(page, 300);
};

// ---------- Admin on a laptop ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await login(ctx, process.env.TEST_ADMIN ?? "omar@test.local");
  ok((await page.getByTestId("scope-all").innerText()).includes("7"), "Focus: Everyone shows the 7 open seeded tasks");
  ok((await page.getByTestId("hero").count()) === 1, "Focus: shows an Up next card");

  await goLine(page);
  ok((await page.getByTestId("tile").count()) === 5, "line: 5 production tasks on the line");
  ok((await page.getByTestId("simple-task").count()) === 2, "line: 2 simple tasks under Other tasks");
  ok((await station(page, "pre").getByTestId("tile").count()) === 5, "line: seeded tasks start in Pre-production");
  await page.screenshot({ path: `${SHOTS}/1-line-en.png` });

  // Drag "Upgrade Minis" to Production
  const a = await tile(page, "Upgrade Minis").boundingBox();
  const b = await station(page, "production").boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 20, a.y + 25, { steps: 5 });
  await page.mouse.move(b.x + b.width / 2, b.y + 200, { steps: 15 });
  await page.mouse.up();
  await settle(page, 800);
  ok((await station(page, "production").getByText("Upgrade Minis").count()) === 1, "line: drag and drop moves a task to Production");

  // Arrows
  const osama = "Osama Munir Ramadan show presentation";
  await tile(page, osama).getByTestId("tile-forward").click();
  await settle(page);
  ok((await station(page, "production").getByText(osama).count()) === 1, "line: forward arrow moves to the next stage");
  await tile(page, osama).getByTestId("tile-back").click();
  await settle(page);
  ok((await station(page, "pre").getByText(osama).count()) === 1, "line: back arrow moves it back");

  // Task details
  await tile(page, osama).click();
  await page.getByTestId("priority-now").click();
  await page.getByTestId("due-tomorrow").click();
  await settle(page);
  ok((await page.getByTestId("due-label").innerText()).includes("Due tomorrow"), "details: quick due date (Tomorrow)");
  await page.getByTestId("person-toggle").filter({ hasText: "omar" }).click();
  const sec = (s) => page.getByTestId(`stage-section-${s}`);
  ok((await sec("pre").getAttribute("data-current")) === "true", "details: steps grouped by stage, current stage marked");
  await sec("pre").getByTestId("checklist-new").fill("Deck structure");
  await sec("pre").getByTestId("checklist-add").click();
  await settle(page, 700);
  await sec("pre").getByTestId("checklist-new").fill("Budget page ميزانية");
  await sec("pre").getByTestId("checklist-add").click();
  await settle(page, 700);
  ok((await sec("pre").getByTestId("checklist-checkbox").count()) === 2, "details: add steps to Pre-production");
  await sec("post").getByTestId("checklist-new").fill("Arabic subtitles");
  await sec("post").getByTestId("checklist-add").click();
  await settle(page, 700);
  ok((await sec("post").getByTestId("checklist-checkbox").count()) === 1 && (await sec("pre").getByTestId("checklist-checkbox").count()) === 2, "details: each stage has its own steps");
  // Ticking every step of the current stage moves the task on; unticking brings it back.
  await sec("pre").getByTestId("checklist-checkbox").nth(0).check();
  await sec("pre").getByTestId("checklist-checkbox").nth(1).check();
  await settle(page, 900);
  ok((await page.getByTestId("drawer-stage").inputValue()) === "production" && (await sec("production").getAttribute("data-current")) === "true", "details: finishing Pre-production steps moves the task to Production");
  await sec("pre").getByTestId("checklist-checkbox").nth(1).uncheck();
  await sec("pre").getByTestId("checklist-checkbox").nth(0).uncheck();
  await settle(page, 900);
  ok((await page.getByTestId("drawer-stage").inputValue()) === "pre", "details: unticking a Pre-production step brings it back");
  await page.getByTestId("person-new").fill("Ahmed (camera)");
  await page.getByTestId("person-add").click();
  await settle(page, 900);
  ok((await page.getByTestId("crew-toggle").filter({ hasText: "Ahmed (camera)" }).getAttribute("aria-pressed")) === "true", "details: add someone without an account to the task");
  const ahmedId = await sec("post").getByTestId("step-person-select").first().locator("option", { hasText: "Ahmed (camera)" }).getAttribute("value");
  await sec("post").getByTestId("step-person-select").first().selectOption(ahmedId);
  await settle(page, 700);
  const tmr = new Date(Date.now() + 86400000);
  const tomorrowISO = `${tmr.getFullYear()}-${String(tmr.getMonth() + 1).padStart(2, "0")}-${String(tmr.getDate()).padStart(2, "0")}`;
  await sec("pre").getByTestId("step-date").first().fill(tomorrowISO);
  await settle(page, 700);
  ok((await sec("pre").getByTestId("step-date-btn").first().innerText()).trim().length > 0 && (await sec("pre").getByTestId("step-date").first().inputValue()) === tomorrowISO, "details: a step can have its own date");
  const omarPid = await sec("pre").getByTestId("step-person-select").first().locator("option", { hasText: "omar" }).first().getAttribute("value");
  await sec("pre").getByTestId("step-person-select").first().selectOption(omarPid);
  await settle(page, 700);
  await page.getByTestId("link-new").fill("youtube.com/watch?v=abc123");
  await page.getByTestId("link-add").click();
  await settle(page, 700);
  ok((await page.getByTestId("links").innerText()).includes("Video"), "details: pasted link is added and labelled Video");
  // Pictures per stage
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAEAAAAAoCAIAAADBrGu+AAAAS0lEQVR4nO3PQQ3AIADAQMAyKhGBl4ngcVnSU9DOfe74s6UDXjWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgfRWwAmnB1FltAAAAAElFTkSuQmCC", "base64");
  await sec("pre").getByTestId("image-input").setInputFiles({ name: "moodboard.png", mimeType: "image/png", buffer: png });
  await sec("pre").getByTestId("image-thumb").first().waitFor({ timeout: 15000 });
  ok((await sec("pre").getByTestId("image-thumb").count()) === 1 && (await sec("post").getByTestId("image-thumb").count()) === 0, "pictures: upload a picture to Pre-production");
  await page.getByTestId("stage-section-published").getByTestId("image-input").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: png });
  await page.getByTestId("stage-section-published").getByTestId("image-thumb").first().waitFor({ timeout: 15000 });
  ok(true, "pictures: upload a picture after publishing");
  await sec("post").getByTestId("image-input").setInputFiles({ name: "photo.heic", mimeType: "image/heic", buffer: Buffer.from("not really an image") });
  await sec("post").getByTestId("image-error").waitFor({ timeout: 10000 });
  ok((await sec("post").getByTestId("image-error").innerText()).includes("photo.heic"), "pictures: unreadable file gives a clear message");
  await sec("pre").getByTestId("image-thumb").first().click();
  await page.getByTestId("lightbox").locator("img").waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="lightbox"] img')?.naturalWidth > 0, null, { timeout: 10000 });
  ok(true, "pictures: opens full size");
  await page.getByTestId("lightbox-close").click();
  await page.getByTestId("task-notes").fill("Tone: warm, family. نبرة دافئة");
  await page.getByTestId("task-title").click(); // blur notes -> save
  await settle(page, 700);
  await page.screenshot({ path: `${SHOTS}/2-details.png` });
  await page.getByTestId("drawer-close").click();
  await settle(page);
  ok((await tile(page, osama).getByTestId("people-stack").count()) === 1, "line: tile shows who's on it");
  ok(await tile(page, osama).evaluate((el) => el.classList.contains("glow-hot")), "line: due soon glows");

  // Reload: everything was saved
  await page.reload();
  await page.getByTestId("tile").first().waitFor();
  await tile(page, osama).click();
  ok((await page.getByTestId("task-notes").inputValue()).includes("نبرة دافئة"), "details: notes saved");
  ok((await page.getByTestId("link-item").count()) === 1, "details: link saved");
  ok((await page.getByTestId("stage-section-pre").getByTestId("image-thumb").count()) === 1, "pictures: saved after reload");
  await page.getByTestId("stage-section-published").getByTestId("image-thumb").first().click();
  await page.getByTestId("image-delete").click();
  await settle(page, 1200);
  ok((await page.getByTestId("stage-section-published").getByTestId("image-thumb").count()) === 0, "pictures: remove a picture");
  ok((await page.getByTestId("crew-toggle").filter({ hasText: "Ahmed (camera)" }).getAttribute("aria-pressed")) === "true", "details: person without an account saved on the task");
  ok((await page.getByTestId("stage-section-pre").getByTestId("step-person-select").first().inputValue()) !== "", "details: step person saved (Pre-production)");
  ok((await page.getByTestId("stage-section-post").getByTestId("step-person-select").first().locator("option:checked").innerText()).includes("Ahmed"), "details: step given to someone without an account");
  await page.getByTestId("drawer-close").click();

  // Filters
  await page.getByTestId("filter-brand").selectOption("glocal_sports");
  await settle(page);
  ok((await page.getByTestId("tile").count()) === 2, "line: brand filter");
  await page.getByTestId("filter-brand").selectOption("");
  const omarId = await page.getByTestId("filter-person").locator("option", { hasText: "omar" }).getAttribute("value");
  await page.getByTestId("filter-person").selectOption(omarId);
  await settle(page);
  ok((await page.getByTestId("tile").count()) === 1, "line: person filter");
  const crewId = await page.getByTestId("filter-person").locator("option", { hasText: "Ahmed" }).getAttribute("value");
  await page.getByTestId("filter-person").selectOption(crewId);
  await settle(page);
  ok((await page.getByTestId("tile").count()) === 1, "line: filter by someone without an account");
  await page.getByTestId("filter-person").selectOption("");
  await page.getByTestId("search").fill("ألعاب");
  await settle(page);
  ok((await page.getByTestId("tile").count()) === 1, "line: Arabic search");
  await page.getByTestId("search").fill("");

  // Focus: my task is up next, mark a step done
  await page.getByRole("link", { name: "Focus" }).first().click();
  await page.getByTestId("hero").waitFor();
  await settle(page);
  ok((await page.getByTestId("scope-mine").getAttribute("aria-selected")) === "true", "Focus: opens on Mine when I have tasks");
  ok((await page.getByTestId("hero-title").innerText()).includes("Osama Munir"), "Focus: my most urgent task is up next");
  ok((await page.getByTestId("hero-next").innerText()).includes("Deck structure"), "Focus: shows the next step");
  ok((await page.getByTestId("hero-next-date").innerText()).includes("Due tomorrow"), "Focus: shows the next step's date");
  ok((await page.getByTestId("countdown").innerText()).includes("1"), "Focus: countdown shows 1 day left");
  await page.screenshot({ path: `${SHOTS}/3-focus-en.png` });
  await page.getByTestId("hero-step-done").click();
  await settle(page);
  ok((await page.getByTestId("hero-next").innerText()).includes("Budget page"), "Focus: Mark step done moves to the next step");
  await page.getByTestId("hero-step-done").click();
  await settle(page);
  ok((await page.getByTestId("hero").innerText()).includes("Next step · Production"), "Focus: finishing the last Pre-production step moves the task to Production");
  ok((await page.getByTestId("lane-now").getByText("Osama Munir").count()) >= 1, "Focus: due soon task sits in Now");
  await page.getByTestId("scope-all").click();
  await settle(page, 300);
  ok((await page.getByTestId("lane-card").count()) === 7, "Focus: Everyone shows all open tasks");

  // Arabic + RTL
  await page.getByTestId("lang-toggle").click();
  await settle(page);
  ok((await page.locator("html").getAttribute("dir")) === "rtl", "Arabic: page is right-to-left");
  await page.getByRole("link", { name: "خط الإنتاج" }).first().click();
  await station(page, "pre").waitFor();
  const pre = await station(page, "pre").boundingBox();
  const prod = await station(page, "production").boundingBox();
  ok(pre.x > prod.x, "Arabic: the production line runs right-to-left");
  await page.screenshot({ path: `${SHOTS}/4-line-ar.png` });
  await page.reload();
  await station(page, "pre").waitFor();
  ok((await page.locator("html").getAttribute("lang")) === "ar", "Arabic: language remembered after reload");
  await page.getByTestId("lang-toggle").click();
  await settle(page);

  // Dark mode, Shows, Team
  await page.getByTestId("theme-toggle").click();
  await page.getByTestId("theme-toggle").click();
  ok(await page.evaluate(() => document.documentElement.classList.contains("dark")), "dark mode switches on");
  await page.getByRole("link", { name: "Shows" }).first().click();
  await page.getByTestId("show-card").first().waitFor();
  ok((await page.getByTestId("show-card").count()) === 7, "Shows page lists the 7 seeded shows");
  await page.getByRole("link", { name: "Team" }).first().click();
  await page.getByTestId("member").first().waitFor();
  ok((await page.getByTestId("member").count()) >= 3, "Team page lists members");

  // Templates: edit, then start a task from one
  await page.getByRole("link", { name: "Templates" }).first().click();
  await page.getByTestId("template-editor").waitFor();
  ok((await page.getByTestId("template-tab").count()) === 2, "Templates: Long episode and Short / Reel to start with");
  const tsec = (s) => page.getByTestId(`template-stage-${s}`);
  const postBefore = await tsec("post").getByTestId("template-step").count();
  await tsec("post").getByTestId("template-step-new").fill("Colour grading");
  await tsec("post").getByTestId("template-step-new-days").fill("3");
  await tsec("post").getByTestId("template-step-add").click();
  await settle(page, 900);
  ok((await tsec("post").getByTestId("template-step").count()) === postBefore + 1, "Templates: add a step");
  await tsec("pre").getByTestId("template-step-text").first().fill("Idea, outline & research");
  await tsec("pre").getByTestId("template-step-text").first().press("Enter");
  await settle(page, 900);
  await tsec("production").getByTestId("template-step-days").first().fill("5");
  await tsec("production").getByTestId("template-step-days").first().press("Enter");
  await settle(page, 900);
  const preBefore = await tsec("pre").getByTestId("template-step").count();
  await tsec("pre").getByTestId("template-step-delete").last().click();
  await settle(page, 900);
  ok((await tsec("pre").getByTestId("template-step").count()) === preBefore - 1, "Templates: remove a step");
  await page.reload();
  await page.getByTestId("template-editor").waitFor();
  ok((await tsec("pre").getByTestId("template-step-text").first().inputValue()) === "Idea, outline & research", "Templates: edit a step (saved)");
  ok((await tsec("production").getByTestId("template-step-days").first().inputValue()) === "5", "Templates: change a step's days (saved)");
  const tplSteps = (await page.getByTestId("template-step").count());
  await page.screenshot({ path: `${SHOTS}/7-templates.png` });

  await goLine(page);
  await page.getByTestId("new-task").click();
  await page.getByTestId("task-title").fill("Osama Munir · Episode 4");
  await page.locator("#task-brand").selectOption("glocal");
  await page.locator("#task-show").selectOption({ label: "Osama Munir" });
  await settle(page, 300);
  ok((await page.getByTestId("template-option").filter({ hasText: "Long episode" }).getAttribute("aria-checked")) === "true", "New task: suggests the Long episode template for a long show");
  await page.getByTestId("new-due-nextweek").click();
  ok((await page.getByTestId("create-task").innerText()).includes(`${tplSteps} steps`), "New task: button says how many steps will be added");
  await page.screenshot({ path: `${SHOTS}/8-new-from-template.png` });
  await page.getByTestId("create-task").click();
  await settle(page, 1200);
  const all = await page.getByTestId("checklist-checkbox").count();
  ok(all === tplSteps, "New task: all template steps added, each under its stage");
  ok((await page.getByTestId("stage-section-production").getByTestId("step-date").first().inputValue()) !== "", "New task: step dates counted back from the due date");
  const prodDate = await page.getByTestId("stage-section-production").getByTestId("step-date").first().inputValue();
  await page.getByTestId("due-tomorrow").click();
  await settle(page, 1500);
  ok((await page.getByTestId("stage-section-production").getByTestId("step-date").first().inputValue()) !== prodDate, "New task: changing the due date moves the step dates");
  await page.getByTestId("drawer-close").click();

  // Admin on a phone-sized screen: the 5-tab bar still fits
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page, 400);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "phone (admin, 5 tabs): no sideways scrolling");
  await page.screenshot({ path: `${SHOTS}/9-phone-admin.png` });
  await ctx.close();
}

// ---------- Editor on a phone ----------
{
  const ctx = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined });
  const page = await login(ctx, process.env.TEST_EDITOR ?? "editor@test.local");
  ok(await page.getByTestId("tabbar").isVisible(), "phone: tab bar at the bottom");
  ok((await page.getByTestId("scope-all").getAttribute("aria-selected")) === "true", "phone: editor with no tasks sees Everyone");
  const first = await page.getByTestId("hero-title").innerText();
  await page.getByTestId("next-card").click();
  await settle(page, 300);
  ok((await page.getByTestId("hero-title").innerText()) !== first, "phone: Next card flips to the next task");
  await page.screenshot({ path: `${SHOTS}/5-phone-focus.png` });
  await page.getByTestId("tabbar").getByRole("link", { name: "Production line" }).click();
  await page.getByTestId("mobile-station-pre").waitFor();
  await page.getByTestId("stage-tab-m-production").click();
  await settle(page, 400);
  await page.screenshot({ path: `${SHOTS}/5b-phone-line.png` });
  const before = await page.getByTestId("mobile-station-production").getByTestId("tile").count();
  await page.getByTestId("mobile-station-production").getByTestId("tile").first().getByTestId("tile-forward").click();
  await settle(page);
  ok((await page.getByTestId("mobile-station-production").getByTestId("tile").count()) === before - 1, "phone: arrow moves a task on");
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "phone: no sideways scrolling");
  await page.getByTestId("lang-toggle").click();
  await settle(page);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "phone Arabic: no sideways scrolling");
  await page.screenshot({ path: `${SHOTS}/6-phone-line-ar.png` });
  await page.getByTestId("lang-toggle").click();
  await ctx.close();
}

// ---------- Viewer: read-only ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await login(ctx, process.env.TEST_VIEWER ?? "viewer@test.local");
  ok((await page.getByTestId("new-task").count()) === 0, "viewer: no New task button");
  ok((await page.getByTestId("hero-step-done").count()) === 0 && (await page.getByTestId("hero-advance").count()) === 0, "viewer: can't mark steps done");
  ok((await page.getByRole("link", { name: "Team" }).count()) === 0, "viewer: no Team link");
  await goLine(page);
  ok((await page.getByTestId("tile-forward").count()) === 0, "viewer: no move arrows");
  await page.getByTestId("tile").first().click();
  ok(await page.getByTestId("task-title").isDisabled(), "viewer: task fields are read-only");
  ok(await page.getByTestId("task-notes").isDisabled(), "viewer: notes are read-only");
  ok((await page.getByTestId("link-new").count()) === 0, "viewer: can't add links");
  ok((await page.getByTestId("image-add").count()) === 0, "viewer: can't add pictures");
  ok((await page.getByTestId("person-new").count()) === 0 && (await page.getByTestId("step-person-select").count()) === 0, "viewer: can't add people or assign steps");
  ok((await page.getByTestId("delete-task").count()) === 0, "viewer: no delete button");
  await page.goto(BASE + "/team");
  await settle(page);
  ok(!page.url().endsWith("/team"), "viewer: /team redirects away");
  await ctx.close();
}

await browser.close();
console.log(failures ? `\n${failures} browser test(s) failed` : "\nAll browser tests passed");
process.exit(failures ? 1 : 0);
