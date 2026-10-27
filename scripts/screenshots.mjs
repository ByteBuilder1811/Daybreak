// Regenerates docs/screenshots against a throwaway in-memory server:
//   npm run build && PGLITE_DIR=memory COOKIE_SECURE=false npx next start -p 3300 &
//   node scripts/screenshots.mjs
import { chromium } from "@playwright/test";

const BASE = process.env.BASE ?? "http://localhost:3300";
const OUT = "docs/screenshots";
const email = `demo${Date.now()}@example.com`;
const password = "demo-password-123";

const ist = (offsetDays = 0, hour = 12) => {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
  return `${day}T${String(hour).padStart(2, "0")}:00:00+05:30`;
};
const day = (offset = 0) => ist(offset).slice(0, 10);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const shot = (name, opts = {}) => page.screenshot({ path: `${OUT}/${name}.png`, ...opts });
const next = async (re) => { await page.getByRole("heading", { level: 1, name: re }).waitFor(); await page.getByTestId("continue").click(); };

// --- sign up and onboard with realistic numbers
await page.goto(`${BASE}/signup`);
await page.getByLabel("Email").fill(email);
await page.getByLabel("Password").fill(password);
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForURL(/onboarding/);
await page.getByLabel("What should we call you?").fill("Aarav");
await page.getByRole("button", { name: "Save preferences" }).click();
await page.getByText("Saved").first().waitFor();
await page.getByTestId("continue").click();
await page.getByRole("heading", { level: 1, name: /Where does your money sit/ }).waitFor();
await page.getByLabel("Account name").fill("HDFC Savings");
await page.getByLabel("Balance", { exact: true }).fill("48500");
await page.getByRole("button", { name: "Add account" }).click();
await page.getByText("✓ HDFC Savings").waitFor();
await page.getByTestId("continue").click();
await page.getByRole("heading", { level: 1, name: /Your income/ }).waitFor();
await page.getByLabel("Amount", { exact: true }).fill("62000");
await page.getByLabel("First / next pay date").fill(day(4));
await page.getByRole("button", { name: "Add income" }).click();
await page.getByText("✓ Salary").waitFor();
await page.getByTestId("continue").click();
await page.getByRole("heading", { level: 1, name: /Bills/ }).waitFor();
for (const [n, a, off] of [["Rent", "14000", 2], ["Electricity", "1800", 3], ["Netflix", "649", 1]]) {
  await page.getByLabel("Name").fill(n);
  await page.getByLabel("Amount", { exact: true }).fill(a);
  await page.getByLabel("First / next due date").fill(day(off));
  await page.getByRole("button", { name: "Add bill" }).click();
  await page.getByText(`✓ ${n}`).waitFor();
}
await page.getByTestId("continue").click();
await page.getByRole("heading", { level: 1, name: /saving for/ }).waitFor();
await page.getByLabel("Goal name").fill("Emergency fund");
await page.getByLabel("Target amount").fill("100000");
await page.getByLabel("Planned per budget period").fill("5000");
await page.getByRole("button", { name: "Add goal" }).click();
await page.getByText("✓ Emergency fund").waitFor();
await page.getByTestId("continue").click();
await page.getByTestId("finish").click();
await page.getByTestId("hero-amount").waitFor();

// --- capture token, then feed bank SMS (with past dates) through the real ingest API
await page.goto(`${BASE}/settings`);
await page.getByRole("button", { name: "Create capture token" }).click();
const banner = page.getByText(/shown only once/);
await banner.waitFor();
const token = (await banner.innerText()).match(/dbk_[A-Za-z0-9_-]+/)[0];
const sms = [
  ["Rs.649.00 debited from A/c XX4821 to VPA netflix@icici (UPI Ref No 610000000001).", -6],
  ["Rs.1,899.00 debited from A/c XX4821 to VPA amazon@apl (UPI Ref No 610000000002).", -5],
  ["Rs.320.00 debited from A/c XX4821 to VPA swiggy@icici (UPI Ref No 610000000003).", -5],
  ["Rs.2,450.00 debited from A/c XX4821 to VPA bigbasket@hdfcbank (UPI Ref No 610000000004).", -3],
  ["Rs.180.00 debited from A/c XX4821 to VPA uber@axisbank (UPI Ref No 610000000005).", -2],
  ["Rs.540.00 debited from A/c XX4821 to VPA zomato@hdfcbank (UPI Ref No 610000000006).", -1],
  ["Rs.3,000.00 credited to A/c XX4821 by UPI from rahul.k@okhdfcbank. UPI Ref 610000000007.", -1],
  ["Rs.1,120.00 debited from A/c XX4821 to VPA amazon@apl (UPI Ref No 610000000008).", 0],
];
for (const [text, off] of sms) {
  const r = await page.request.post(`${BASE}/api/ingest`, { headers: { Authorization: `Bearer ${token}` }, data: { text, receivedAt: ist(off, 14) } });
  if (!(await r.json()).status) throw new Error("ingest failed");
}
// label all but the newest few so the inbox still has something to show
await page.goto(`${BASE}/review`);
await page.getByTestId("review-card").first().waitFor();
for (let i = 0; i < 5; i++) {
  const card = page.getByTestId("review-card").last();
  await card.getByTestId("review-save").click();
  await page.waitForTimeout(700);
}

// --- screenshots
const dismiss = async () => { const later = page.getByTestId("review-later"); if (await later.isVisible().catch(() => false)) await later.click(); };
await page.goto(`${BASE}/`);
await page.getByTestId("hero-amount").waitFor();
await page.waitForTimeout(1500);
await shot("review-popup");          // popup is open on first load
await dismiss();
await page.waitForTimeout(400);
await shot("dashboard");
await page.locator("[aria-labelledby=wk]").scrollIntoViewIfNeeded();
await page.evaluate(() => window.scrollBy(0, -120));
await page.waitForTimeout(900);
await shot("dashboard-week");
await page.goto(`${BASE}/transactions`); await dismiss(); await page.waitForTimeout(800); await shot("transactions");
await page.goto(`${BASE}/insights`); await dismiss(); await page.waitForTimeout(1200);
await page.getByRole("heading", { name: "By category" }).evaluate((e) => e.scrollIntoView({ block: "start" }));
await page.evaluate(() => window.scrollBy(0, -24));
await page.waitForTimeout(1500); await shot("insights");
await page.goto(`${BASE}/settings`); await dismiss(); await page.waitForTimeout(600);
await page.locator("section[aria-labelledby=cap-h]").screenshot({ path: `${OUT}/auto-capture.png` }); // section only (no permission-state noise)

// desktop dashboard
const d = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
const dp = await d.newPage();
await dp.goto(`${BASE}/login`);
await dp.getByLabel("Email").fill(email);
await dp.getByLabel("Password").fill(password);
await dp.getByRole("button", { name: "Sign in" }).click();
await dp.getByTestId("hero-amount").waitFor();
await dp.evaluate(() => sessionStorage.setItem("review-dismissed", "1"));
await dp.reload(); await dp.getByTestId("hero-amount").waitFor(); await dp.waitForTimeout(1500);
await dp.screenshot({ path: `${OUT}/dashboard-desktop.png` });
await browser.close();
console.log("done");
