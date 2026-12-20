// Local-only: tests invite link + magic link using the local Mailpit inbox.
import { chromium } from "@playwright/test";
const BASE = "http://localhost:5173";
const MAIL = "http://127.0.0.1:54324";
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
let failures = 0;
const ok = (c, n) => { console.log(`${c ? "PASS" : "FAIL"}  ${n}`); if (!c) failures++; };

async function latestLink(to) {
  for (let i = 0; i < 20; i++) {
    const list = await (await fetch(`${MAIL}/api/v1/search?query=to:${encodeURIComponent(to)}`)).json();
    if (list.messages?.length) {
      const msg = await (await fetch(`${MAIL}/api/v1/message/${list.messages[0].ID}`)).json();
      const m = msg.HTML.match(/href="([^"]+)"/);
      return m[1].replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

// Admin invites by email
const admin = await (await b.newContext()).newPage();
admin.on("dialog", (d) => d.accept());
await admin.goto(BASE);
await admin.getByTestId("login-email").fill("omar@test.local");
await admin.getByTestId("login-password").fill("Passw0rd!");
await admin.getByTestId("login-submit").click();
await admin.getByTestId("focus-headline").first().waitFor();
await admin.goto(`${BASE}/team`);
const email = `new${Date.now()}@test.local`;
await admin.getByTestId("invite-email").fill(email);
await admin.getByTestId("invite-role-viewer").check();
await admin.getByTestId("method-invite").check();
await admin.getByTestId("invite-submit").click();
await admin.getByTestId("team-notice").waitFor();
ok(true, "admin sent an invite from the Team page");

const link = await latestLink(email);
ok(!!link, "invite email arrived");
const invitee = await (await b.newContext()).newPage();
await invitee.goto(link);
await invitee.getByTestId("new-password").waitFor({ timeout: 15000 });
ok(true, "invite link opens 'Set your password'");
await invitee.getByTestId("new-password").fill("BrandNew123");
await invitee.getByTestId("save-password").click();
await invitee.getByTestId("focus-headline").first().waitFor();
ok((await invitee.getByTestId("new-task").count()) === 0, "invited viewer lands on the board, read-only");

// Magic link
const ml = await (await b.newContext()).newPage();
await ml.goto(BASE);
await ml.getByTestId("mode-link").click();
await ml.getByTestId("login-email").fill(email);
await ml.getByTestId("login-submit").click();
await ml.getByTestId("login-msg").waitFor();
await new Promise((r) => setTimeout(r, 1500));
const link2 = await latestLink(email);
ok(!!link2 && link2 !== link, "magic link email arrived");
await ml.goto(link2);
await ml.getByTestId("focus-headline").first().waitFor({ timeout: 15000 });
ok(true, "magic link signs the user in");

// Clean up: remove the invited user
await admin.reload();
const row = admin.locator("[data-testid=member]", { hasText: email });
await row.getByTestId("member-remove").click();
await admin.waitForTimeout(1000);
ok((await admin.locator("[data-testid=member]", { hasText: email }).count()) === 0, "admin can remove a member from the Team page");

await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nAll auth-flow tests passed");
process.exit(failures ? 1 : 0);
