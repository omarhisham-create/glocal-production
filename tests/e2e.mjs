// End-to-end check in a real browser. Run with the app on BASE_URL.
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
  page.on("pageerror", (e) => console.log("  page error:", e.message));
  await page.goto(BASE);
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(PW);
  await page.getByTestId("login-submit").click();
  await page.getByTestId("task-card").first().waitFor({ timeout: 15000 });
  return page;
}

const settle = (page) => page.waitForTimeout(400);
const card = (page, title) => page.locator(`[data-testid=task-card][data-task-title="${title}"]`);

// ---------- Admin on a laptop ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await login(ctx, process.env.TEST_ADMIN ?? "omar@test.local");
  // Make sure we start in English
  if ((await page.locator("html").getAttribute("lang")) === "ar") await page.getByTestId("lang-toggle").click();
  await page.waitForTimeout(300);
  ok((await page.getByTestId("task-card").count()) === 7, "board shows the 7 seeded tasks");
  ok((await page.getByTestId("column-todo").getByTestId("task-card").count()) === 7, "all seeded tasks are in To do");
  ok((await card(page, "Upgrade Minis").innerText()).includes("0/3"), "card shows checklist progress 0/3");
  await page.screenshot({ path: `${SHOTS}/1-laptop-board-en.png` });

  // Drag "Upgrade Minis" to In progress
  const src = card(page, "Upgrade Minis");
  const dst = page.getByTestId("column-in_progress");
  const a = await src.boundingBox();
  const b = await dst.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 + 5, { steps: 5 });
  await page.mouse.move(b.x + b.width / 2, b.y + 80, { steps: 15 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  ok((await dst.getByText("Upgrade Minis").count()) === 1, "drag and drop moves a task to In progress");

  // Open card, tick item, add item, reorder, delete
  await card(page, "Upgrade Minis").click();
  await page.getByTestId("checklist-checkbox").first().check();
  await page.getByTestId("checklist-new").fill("Edit تجربة");
  await page.getByTestId("checklist-add").click();
  await page.waitForTimeout(800);
  ok((await page.getByTestId("checklist-checkbox").count()) === 4, "can add a checklist item");
  await page.locator('[data-testid=checklist] li').nth(3).getByRole("button", { name: "Move up" }).click();
  await page.waitForTimeout(600);
  const texts = await page.getByTestId("checklist-text").evaluateAll((els) => els.map((e) => e.value));
  ok(texts[2] === "Edit تجربة", "can reorder checklist items");
  await page.screenshot({ path: `${SHOTS}/2-laptop-task-open.png` });
  await page.locator('[data-testid=checklist] li').nth(2).getByTestId("checklist-delete").click();
  await page.waitForTimeout(600);
  ok((await page.getByTestId("checklist-checkbox").count()) === 3, "can delete a checklist item");
  await page.getByTestId("drawer-close").click();
  await page.waitForTimeout(300);
  ok((await card(page, "Upgrade Minis").innerText()).includes("1/3"), "card progress updates to 1/3");

  // Filters + search
  await page.getByTestId("filter-brand").selectOption("glocal_sports");
  await settle(page);
  ok((await page.getByTestId("task-card").count()) === 2, "brand filter works");
  await page.getByTestId("filter-brand").selectOption("");
  await page.getByTestId("search").fill("minis");
  await settle(page);
  ok((await page.getByTestId("task-card").count()) === 1, "search by title works");
  await page.getByTestId("search").fill("حصة");
  await settle(page);
  ok((await page.getByTestId("task-card").count()) === 1, "search works with Arabic text");
  await page.getByTestId("search").fill("");

  // Arabic + RTL
  await page.getByTestId("lang-toggle").click();
  await page.waitForTimeout(400);
  ok((await page.locator("html").getAttribute("dir")) === "rtl", "Arabic switches the page to RTL");
  const colX = async (s) => (await page.getByTestId(`column-${s}`).boundingBox()).x;
  ok((await colX("todo")) > (await colX("done")), "columns mirror in RTL (To do on the right)");
  await page.screenshot({ path: `${SHOTS}/3-laptop-board-ar.png` });
  await card(page, "Write 8 Business Class episodes").click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/4-laptop-task-ar.png` });
  await page.getByTestId("drawer-close").click();
  // Remembered per user: reload and check
  await page.reload();
  await page.getByTestId("task-card").first().waitFor();
  ok((await page.locator("html").getAttribute("lang")) === "ar", "language is remembered after reload");

  // Dark mode
  await page.getByTestId("theme-toggle").click(); // system -> light
  await page.getByTestId("theme-toggle").click(); // light -> dark
  ok(await page.locator("html").evaluate((e) => e.classList.contains("dark")), "dark mode toggles");
  await page.screenshot({ path: `${SHOTS}/5-laptop-board-ar-dark.png` });
  await page.getByTestId("theme-toggle").click(); // dark -> system
  await page.getByTestId("lang-toggle").click(); // back to English
  await page.waitForTimeout(300);

  // Shows page
  await page.getByRole("link", { name: "Shows" }).click();
  await page.getByTestId("show-card").first().waitFor();
  ok((await page.getByTestId("show-card").count()) === 7, "shows page lists 7 seeded shows");
  await page.screenshot({ path: `${SHOTS}/6-laptop-shows.png` });
  await page.getByText("Minis", { exact: true }).click();
  await page.getByTestId("show-task").first().waitFor();
  ok((await page.getByTestId("show-task").count()) === 1, "show page lists its tasks");
  await page.screenshot({ path: `${SHOTS}/7-laptop-show-detail.png` });

  // Team page
  await page.getByRole("link", { name: "Team" }).click();
  await page.getByTestId("member").first().waitFor();
  ok((await page.getByTestId("member").count()) >= 3, "team page lists members");
  await page.screenshot({ path: `${SHOTS}/8-laptop-team.png` });

  // Put the task back for repeatable runs
  await page.getByRole("link", { name: "Board" }).click();
  await card(page, "Upgrade Minis").click();
  await page.getByTestId("checklist-checkbox").first().uncheck();
  await page.getByTestId("drawer-status").selectOption("todo");
  await page.waitForTimeout(500);
  await ctx.close();
}

// ---------- Editor on a phone ----------
{
  const ctx = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined });
  const page = await login(ctx, process.env.TEST_EDITOR ?? "editor@test.local");
  await page.screenshot({ path: `${SHOTS}/9-phone-board-en.png` });
  const sel = card(page, "Scout studios for long-format shows").getByTestId("card-status");
  ok(await sel.isVisible(), "phone: each card has a status menu");
  await sel.selectOption("in_progress");
  await page.waitForTimeout(600);
  await page.getByTestId("tab-in_progress").tap();
  ok((await card(page, "Scout studios for long-format shows").count()) === 1, "phone: status menu moves the task");
  await card(page, "Scout studios for long-format shows").getByTestId("card-status").selectOption("todo");
  await page.getByTestId("tab-todo").tap();
  await card(page, "Hire Content Producer & Reel Creator").tap();
  await page.getByTestId("checklist-checkbox").first().waitFor();
  await page.screenshot({ path: `${SHOTS}/10-phone-task-open.png` });
  await page.getByTestId("checklist-checkbox").first().tap();
  await page.waitForTimeout(500);
  ok(await page.getByTestId("checklist-checkbox").first().isChecked(), "phone: can tick a checklist item");
  await page.getByTestId("checklist-checkbox").first().tap();
  await page.waitForTimeout(500);
  await page.getByTestId("drawer-close").tap();
  await page.getByTestId("lang-toggle").tap();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/11-phone-board-ar.png` });
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok(scroll, "phone: no sideways scrolling in Arabic");
  await page.getByTestId("lang-toggle").tap();
  await ctx.close();
}

// ---------- Viewer ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await login(ctx, process.env.TEST_VIEWER ?? "viewer@test.local");
  ok((await page.getByTestId("new-task").count()) === 0, "viewer: no New task button");
  ok((await page.getByRole("link", { name: "Team" }).count()) === 0, "viewer: no Team page link");
  // Try dragging anyway
  const src = card(page, "Upgrade Minis");
  const a = await src.boundingBox();
  const b = await page.getByTestId("column-done").boundingBox();
  await page.mouse.move(a.x + 40, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + 100, b.y + 80, { steps: 15 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  ok((await page.getByTestId("column-done").getByText("Upgrade Minis").count()) === 0, "viewer: cannot drag tasks");
  await src.click();
  ok(await page.getByTestId("task-title").isDisabled(), "viewer: task fields are read-only");
  ok(await page.getByTestId("checklist-checkbox").first().isDisabled(), "viewer: checklist can't be ticked");
  ok((await page.getByTestId("delete-task").count()) === 0, "viewer: no delete button");
  await page.screenshot({ path: `${SHOTS}/12-viewer-task.png` });
  await page.goto(`${BASE}/team`);
  await page.waitForTimeout(800);
  ok(!page.url().endsWith("/team"), "viewer: /team redirects away");
  await ctx.close();
}

await browser.close();
console.log(failures ? `\n${failures} FAILED` : "\nAll browser tests passed");
process.exit(failures ? 1 : 0);
