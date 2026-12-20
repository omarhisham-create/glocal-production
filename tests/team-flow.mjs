// Adding a member with a temporary password: typo check, share box, first-sign-in password change.
// Run with the app on BASE_URL and local Supabase (see README "Tests").
import { chromium } from "@playwright/test";
const B=process.env.BASE_URL ?? 'http://127.0.0.1:5173'; const b = await chromium.launch({ executablePath: process.env.CHROME || undefined }); let fails=0;
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m); if(!c) fails++;};
const ctx=await b.newContext({permissions:['clipboard-read','clipboard-write']}); await ctx.addInitScript(()=>localStorage.setItem('lang','en'));
const p=await ctx.newPage(); await p.goto(B);
await p.getByTestId('login-email').fill('omar@test.local'); await p.fill('input[type=password]','Passw0rd!'); await p.keyboard.press('Enter');
await p.getByTestId('focus-headline').first().waitFor(); await p.goto(B+'/team');
const em='newbie'+Date.now()+'@test.local';
await p.getByTestId('invite-email').fill('typo@company.con'); await p.getByTestId('invite-role-viewer').check(); await p.getByTestId('invite-password').fill('TempPass99'); await p.getByTestId('invite-submit').click();
await p.getByTestId('team-error').waitFor(); ok((await p.getByTestId('team-error').innerText()).includes('typo'), 'typo email blocked');
await p.getByTestId('invite-email').fill(em); await p.getByTestId('invite-submit').click();
await p.getByTestId('team-share').waitFor({timeout:15000}); const s=await p.getByTestId('team-share').innerText();
ok(s.includes(em)&&s.includes('TempPass99')&&s.includes(B), 'share box shows link, email, password');
await p.getByRole('button',{name:'Copy'}).click(); ok((await p.evaluate(()=>navigator.clipboard.readText())).includes('TempPass99'),'copy works');
const c2=await b.newContext(); await c2.addInitScript(()=>localStorage.setItem('lang','en')); const q=await c2.newPage(); await q.goto(B);
await q.getByTestId('login-email').fill(em); await q.fill('input[type=password]','TempPass99'); await q.keyboard.press('Enter');
await q.getByTestId('new-password').waitFor({timeout:15000}); ok(true,'temp-password user is asked to choose own password');
await q.getByTestId('new-password').fill('MyOwnPass123'); await q.getByTestId('save-password').click();
await q.getByTestId('focus-headline').first().waitFor({timeout:15000}); ok(true,'after choosing password, board opens');
await q.reload(); await q.getByTestId('focus-headline').first().waitFor({timeout:15000}); ok(await q.getByTestId('new-password').count()===0,'not asked again after reload');
const c3=await b.newContext(); await c3.addInitScript(()=>localStorage.setItem('lang','en')); const r=await c3.newPage(); await r.goto(B);
await r.getByTestId('login-email').fill(em); await r.fill('input[type=password]','MyOwnPass123'); await r.keyboard.press('Enter');
await r.getByTestId('focus-headline').first().waitFor({timeout:15000}); ok(true,'new password works on another device');
const c4=await b.newContext(); await c4.addInitScript(()=>localStorage.setItem('lang','en')); const e=await c4.newPage(); await e.goto(B+'/#error=access_denied&error_code=otp_expired&error_description=x');
await e.getByTestId('login-msg').waitFor(); ok((await e.getByTestId('login-msg').innerText()).includes('expired'),'expired link shows a clear message');
await b.close(); console.log(fails?'FAILED '+fails:'All team-flow checks passed'); process.exit(fails?1:0);
