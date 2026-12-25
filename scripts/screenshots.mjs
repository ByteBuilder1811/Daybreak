// Regenerates docs/screenshots with made-up data against a throwaway in-memory server:
//   npm run build && PGLITE_DIR=memory COOKIE_SECURE=false npx next start -p 3300 &
//   node scripts/screenshots.mjs
import { chromium } from "@playwright/test";

const B = process.env.BASE ?? "http://localhost:3300", OUT = "docs/screenshots";
const ist = (o, h = 12) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + o * 864e5)) + `T${String(h).padStart(2, "0")}:00:00+05:30`;
const day = (o) => ist(o).slice(0, 10);
const browser = await chromium.launch();
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true };
const ctx = await browser.newContext(phone);
const p = await ctx.newPage();
const shot = (name, page = p) => page.screenshot({ path: `${OUT}/${name}.png` });
const step = async (re, fill = async () => {}) => { await p.getByRole("heading", { level: 1, name: re }).waitFor(); await fill(); await p.getByTestId("continue").click(); };

await p.goto(`${B}/signup`);
await p.getByLabel("Email").fill(`demo${Date.now()}@example.com`);
await p.getByLabel("Password").fill("demo-password-123");
await p.getByRole("button", { name: "Create account" }).click();
await step(/basics/, () => p.getByLabel("Your name").fill("Priya"));
await step(/in your account/, async () => { await p.getByLabel("Account name").fill("HDFC Savings"); await p.getByLabel("Balance", { exact: true }).fill("48500"); await p.getByLabel("Balance as of").fill(day(-25)); });
await step(/get paid/, async () => { await p.getByLabel("Amount", { exact: true }).fill("62000"); await p.getByLabel("Next pay date").fill(day(9)); });
await step(/bills are coming/, async () => {
  for (const [n, a, o] of [["Rent", "14000", 4], ["Electricity", "1800", 1], ["Netflix", "649", 2]]) {
    await p.getByLabel("Name").fill(n); await p.getByLabel("Amount", { exact: true }).fill(a); await p.getByLabel("Next due date").fill(day(o));
    await p.getByRole("button", { name: "Add bill" }).click(); await p.getByLabel("Added so far").getByText(n).waitFor();
  }
});
await step(/Saving for/, async () => { await p.getByLabel("Goal name").fill("Emergency fund"); await p.getByLabel("Target amount").fill("100000"); await p.getByLabel("Set aside each period").fill("5000"); });
await p.getByTestId("finish").click();
await p.getByTestId("hero-amount").waitFor();

await p.goto(`${B}/settings`);
await p.getByRole("button", { name: "Create capture token" }).click();
const token = (await p.locator("code", { hasText: "dbk_" }).innerText()).trim();
const spend = [["apollopharmacy@ybl", 860], ["rapido@axis", 96], ["swiggy@icici", 640], ["bigbasket@hdfcbank", 2450], ["amazon@apl", 1899], ["uber@axisbank", 380], ["zomato@hdfcbank", 740], ["blinkit@icici", 912], ["airtel@axis", 799], ["swiggy@icici", 410], ["zepto@hdfcbank", 1388], ["amazon@apl", 2240], ["uber@axisbank", 260], ["bigbasket@hdfcbank", 1760], ["zomato@hdfcbank", 540], ["amazon@apl", 420]];
let ref = 0;
for (const [i, [who, amt]] of spend.entries()) {
  const r = await p.request.post(`${B}/api/ingest`, { headers: { Authorization: `Bearer ${token}` }, data: { text: `Rs.${amt}.00 debited from A/c XX4821 to VPA ${who} (UPI Ref No 61000000${String(ref++).padStart(4, "0")}).`, receivedAt: ist(-(spend.length - 1 - i), 9) } });
  if ((await r.json()).status !== "created") throw new Error("ingest failed");
}
await p.goto(`${B}/`);
await p.getByTestId("review-popup").waitFor(); await p.waitForTimeout(600);
await shot("review-popup");
await p.getByTestId("review-later").click(); await p.waitForTimeout(300);
await shot("dashboard");
for (const [name, url] of [["transactions", "/transactions"], ["bills", "/bills"], ["insights", "/insights"]]) { await p.goto(B + url); await p.waitForTimeout(700); await shot(name); }
await p.goto(`${B}/lab`);
for (const n of ["duplicate", "refund_race"]) { await p.getByTestId(`scenario-${n}`).getByRole("button").click(); await p.locator(`[data-testid=scenario-${n}][data-result=pass]`).waitFor(); }
await p.evaluate(() => document.querySelector("[data-testid=scenario-duplicate]").scrollIntoView({ block: "start" })); await p.waitForTimeout(300);
await shot("reliability-lab");

const wide = await browser.newContext({ viewport: { width: 1360, height: 860 }, storageState: await ctx.storageState() });
await wide.addCookies([{ name: "theme", value: "light", url: B }]);
const d = await wide.newPage();
await d.addInitScript(() => sessionStorage.setItem("review-dismissed", "1"));
await d.goto(`${B}/`); await d.getByTestId("hero-amount").waitFor(); await d.waitForTimeout(600);
await shot("dashboard-desktop", d);
await browser.close();
console.log("done");
