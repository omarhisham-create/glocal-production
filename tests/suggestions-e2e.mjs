// Level 3 in a real browser: Galal and Hossieny suggest, Shahenda decides, Galal sees the outcome.
// Needs VIDEO (a Glocal video with Pre-production steps) and SHOW (a program) ids in env.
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
  await p.goto(BASE);
  await p.getByTestId("login-email").fill(`${who}@test.local`);
  await p.getByTestId("login-password").fill("Passw0rd!");
  await p.getByTestId("login-submit").click();
  await p.getByTestId("home-hello").waitFor();
  return p;
}
const tag = `${Date.now() % 100000}`;
const stepName = `Book the studio ${tag}`;
const note = `Move the shoot a week later ${tag}`;

// Galal suggests a step, a date change and a note
{
  const p = await login("galal");
  await p.goto(`${BASE}/videos/${process.env.VIDEO}`);
  await p.getByTestId("video-page").waitFor();
  ok((await p.getByTestId("checklist-new").count()) === 0, "Galal still can't add steps directly");
  await p.getByTestId("suggest-step-text").fill(stepName);
  await p.getByTestId("suggest-step-due").fill("2027-01-20");
  await p.getByTestId("suggest-step-people-add").selectOption({ label: "Shahenda" });
  await p.getByTestId("suggest-step-send").click();
  await p.getByTestId("suggest-sent").first().waitFor();
  ok(true, "Galal suggests a new step with a person and a date");
  await p.getByTestId("step-open").first().click();
  await p.getByTestId("suggest-change").waitFor();
  await p.getByTestId("suggest-due").fill("2027-01-25");
  await p.getByTestId("suggest-change-send").click();
  await p.getByTestId("suggest-change").waitFor({ state: "detached" }).catch(() => {});
  ok((await p.getByTestId("suggest-sent").count()) >= 1, "Galal suggests a new date for a step");
  await p.getByTestId("suggest-note-text").fill(note);
  await p.getByTestId("suggest-note-send").click();
  await p.getByTestId("suggestion-text").filter({ hasText: note }).waitFor();
  ok(true, "Galal writes a suggestion; it shows on the video, waiting");
  await p.goto(BASE);
  await p.getByTestId("suggestions").waitFor();
  ok((await p.getByTestId("suggestion").filter({ hasText: stepName }).count()) === 1, "Galal's My day lists his suggestions");
  await p.context().close();
}

// Hossieny suggests on a program
{
  const p = await login("hossieny");
  await p.goto(`${BASE}/shows/${process.env.SHOW}`);
  await p.getByTestId("suggest-note-text").fill(`Add a behind-the-scenes reel ${tag}`);
  await p.getByTestId("suggest-note-send").click();
  await p.getByTestId("suggestion-text").filter({ hasText: "behind-the-scenes" }).waitFor();
  ok(true, "Hossieny suggests on a program");
  await p.context().close();
}

// Maram sees no suggestion boxes
{
  const p = await login("maram");
  ok((await p.getByTestId("suggestions").count()) === 0, "Maram has no suggestions card");
  await p.context().close();
}

// Shahenda decides
{
  const p = await login("shahenda");
  const card = p.getByTestId("suggestions");
  await card.waitFor();
  ok((await card.getByTestId("suggestion").count()) === 4, "Shahenda sees all 4 suggestions on My day");
  await card.getByTestId("suggestion").filter({ hasText: stepName }).getByTestId("suggestion-accept").click();
  await card.getByTestId("suggestion").filter({ hasText: stepName }).waitFor({ state: "detached" });
  ok(true, "Shahenda accepts the new step");
  const dateRow = card.getByTestId("suggestion").filter({ hasText: "25 Jan" });
  await dateRow.getByTestId("suggestion-decline").click();
  await dateRow.getByTestId("suggestion-reply").fill("Too late for us");
  await dateRow.getByTestId("suggestion-decline-send").click();
  await p.waitForTimeout(800);
  await card.getByTestId("suggestion").filter({ hasText: note }).getByTestId("suggestion-accept").click();
  await p.waitForTimeout(800);
  ok((await card.getByTestId("suggestion").filter({ hasText: tag }).count()) === 1, "Only Hossieny's is left waiting");
  await p.goto(`${BASE}/videos/${process.env.VIDEO}`);
  const row = p.getByTestId("step-row").filter({ hasText: stepName });
  await row.waitFor();
  ok((await row.getByTestId("step-who").innerText()).includes("Shahenda") && /20/.test(await row.getByTestId("step-due").innerText()), "The accepted step is on the video with Shahenda and the date");
  await p.context().close();
}

// Galal sees what happened
{
  const p = await login("galal");
  const card = p.getByTestId("suggestions");
  await card.waitFor();
  ok((await card.getByTestId("suggestion").filter({ hasText: stepName }).getByTestId("suggestion-status").innerText()).includes("Done"), "Galal sees his step was done");
  const declined = await card.getByTestId("suggestion").filter({ hasText: "25 Jan" }).getByTestId("suggestion-status").innerText();
  ok(declined.includes("Not this time") && declined.includes("Too late for us"), "Galal sees the no thanks and why");
  await p.context().close();
}

// Arabic
{
  const p = await login("hossieny");
  await p.getByRole("button", { name: "العربية" }).click().catch(() => {});
  await p.waitForTimeout(500);
  ok((await p.getByText("اقتراحاتك").count()) >= 1, "Arabic: Hossieny's card says اقتراحاتك");
  await p.getByRole("button", { name: "English" }).click().catch(() => {});
  await p.waitForTimeout(300);
  await p.context().close();
}

ok(errors.length === 0, `No page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
await b.close();
console.log(failures ? `${failures} failed` : "All passed");
process.exit(failures ? 1 : 0);
