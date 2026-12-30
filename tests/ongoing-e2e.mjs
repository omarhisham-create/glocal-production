// Ongoing programs: setup once, then add episodes in a batch. Needs SPORTS_SHOW and BC_SHOW ids in env.
import { chromium } from "@playwright/test";
const BASE = "http://localhost:5173";
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
let failures = 0;
const ok = (c, n) => { console.log(`${c ? "PASS" : "FAIL"}  ${n}`); if (!c) failures++; };
const errors = [];
const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => errors.push(e.message));
p.on("dialog", (d) => d.accept());
await p.goto(BASE);
await p.getByTestId("login-email").fill("shahenda@test.local");
await p.getByTestId("login-password").fill("Passw0rd!");
await p.getByTestId("login-submit").click();
await p.getByTestId("home-hello").waitFor();

// A Sports program still being set up
await p.goto(`${BASE}/shows/${process.env.SPORTS_SHOW}`);
await p.getByTestId("setup-card").waitFor();
ok((await p.getByTestId("new-video").count()) === 0 && (await p.getByTestId("add-episodes").count()) === 1, "Ongoing program: Add episodes instead of New video");
await p.getByTestId("setup-open").click();
await p.getByTestId("video-page").waitFor();
ok((await p.getByTestId("stage-tile-production").count()) === 0, "Setup page has steps only, no Shooting/Post");
await p.getByTestId("checklist-new").fill("Scout the pitch");
await p.getByTestId("add-step-who").selectOption({ label: "Shahenda" });
await p.getByTestId("add-step-due").fill("2027-01-05");
await p.getByTestId("checklist-add").click();
const row = p.getByTestId("step-row").filter({ hasText: "Scout the pitch" });
await row.waitFor();
await p.goBack();
await p.getByTestId("setup-step").filter({ hasText: "Scout the pitch" }).waitFor();
ok((await p.getByTestId("setup-step").filter({ hasText: "Shahenda" }).count()) === 1, "Setup step shows on the program page with its person");
ok((await p.getByTestId("show-task").filter({ hasText: "Setup ·" }).count()) === 0, "The setup isn't listed as an episode");
// Tick it: setup folds away, and stays in setup (doesn't jump to Shooting)
await p.getByTestId("setup-open").click();
await row.getByTestId("checklist-checkbox").check();
await p.waitForTimeout(800);
ok((await p.getByTestId("stage-card-production").count()) === 0, "Finished setup doesn't move to Shooting");
await p.goBack();
await p.getByTestId("setup-finished").waitFor();
ok(true, "Finished setup folds into one line");

// Business Class: four January episodes shot on one day
await p.goto(`${BASE}/shows/${process.env.BC_SHOW}`);
await p.getByTestId("add-episodes").click();
await p.locator("#ep-count").fill("4");
await p.locator("#ep-shoot").fill("2027-01-14");
await p.locator("#ep-shooters-add").selectOption({ label: "Shahenda" });
await p.locator("#ep-editors-add").selectOption({ label: "Mona (editor)" });
await p.getByTestId("episodes-save").click();
await p.getByTestId("show-task").filter({ hasText: "Episode 4" }).waitFor();
ok((await p.getByTestId("show-task").filter({ hasText: /Episode \d/ }).count()) === 4, "Four episodes added at once");
await p.getByTestId("show-task").filter({ hasText: "Episode 2" }).first().click();
await p.getByTestId("video-page").waitFor();
ok((await p.getByTestId("stage-tile-production").innerText()).includes("Now") && (await p.getByTestId("stage-tile-pre").count()) === 0, "Episodes start at Shooting, with no Pre-production");
ok((await p.getByTestId("video-page").innerText()).includes("14"), "They share the shoot day");
ok(!(await p.getByTestId("stage-tile-production").innerText()).includes("Nobody") && !(await p.getByTestId("stage-tile-post").innerText()).includes("Nobody"), "Shooting and Post already have people");
await p.goBack();
await p.getByTestId("add-episodes").click();
ok((await p.locator("#ep-first").inputValue()) === "5", "Next batch starts at episode 5");
ok((await p.getByTestId("ep-shooters").innerText()).includes("Shahenda") && (await p.getByTestId("ep-editors").innerText()).includes("Mona"), "It remembers who worked on the last episodes");

// A Sports program shot one episode a week
await p.goto(`${BASE}/shows/${process.env.SPORTS_SHOW}`);
await p.getByTestId("add-episodes").click();
await p.locator("#ep-count").fill("3");
await p.locator("#ep-every").selectOption("7");
await p.locator("#ep-shoot").fill("2027-01-07");
await p.locator("#ep-gap").selectOption("3");
ok((await p.getByTestId("episodes-preview").innerText()).includes("21"), "Weekly: preview shows shoots from Jan 7 to Jan 21");
await p.getByTestId("episodes-save").click();
await p.getByTestId("show-task").filter({ hasText: "Episode 3" }).waitFor();
ok((await p.getByTestId("show-task").filter({ hasText: "Episode 3" }).innerText()).includes("21"), "Weekly: episode 3 is shot two weeks after episode 1");

// The program form says ongoing
await p.getByTestId("edit-show").click();
ok(await p.getByTestId("show-ongoing").isChecked(), "Program form: Ongoing is chosen");

ok(errors.length === 0, `No page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
await b.close();
console.log(failures ? `${failures} failed` : "All passed");
process.exit(failures ? 1 : 0);
