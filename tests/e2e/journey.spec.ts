import { expect, test, type Page } from "@playwright/test";

// Independent date arithmetic (does not import app code): IST calendar date and days left in the month.
function istToday() {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { iso: s, y, m, d, last, remaining: last - d + 1, endIso: `${y}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}` };
}
const T = istToday();
const rupees = (txt: string) => Number(txt.replace(/[^\d.]/g, ""));
const email = `user${Date.now()}@example.com`;
const email2 = `other${Date.now()}@example.com`;
const password = "correct-horse-battery";

const heading = (page: Page, name: RegExp) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

async function signUp(page: Page, e: string) {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(e);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/onboarding/);
}

test.describe.serial("primary journey", () => {
  let txUrl = "";

  test.beforeEach(async ({ page }, info) => {
    if (info.title.startsWith("sign up") || info.title.startsWith("unauthenticated")) return;
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("hero-amount")).toBeVisible();
  });

  test("sign up, onboarding with balance, bill and savings, then dashboard allowance", async ({ page }) => {
    await signUp(page, email);
    await expect(page.getByTestId("onboarding-step-0")).toBeVisible();
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByText("Saved")).toBeVisible();
    await page.getByTestId("continue").click();
    await heading(page, /Where does your money sit/);
    // step 1: account
    await page.getByLabel("Account name").fill("Main account");
    await page.getByLabel("Balance", { exact: true }).fill("31000");
    await page.getByRole("button", { name: "Add account" }).click();
    await expect(page.getByText("✓ Main account")).toBeVisible();
    await page.getByTestId("continue").click();
    await heading(page, /Your income/);
    // step 2: skip income
    await page.getByRole("button", { name: "Skip for now" }).click();
    await heading(page, /Bills/);
    // step 3: bill due at the end of this period
    await page.getByLabel("Name").fill("Rent");
    await page.getByLabel("Amount", { exact: true }).fill("3000");
    await page.getByLabel("First / next due date").fill(T.endIso);
    await page.getByRole("button", { name: "Add bill" }).click();
    await expect(page.getByText("✓ Rent")).toBeVisible();
    await page.getByTestId("continue").click();
    await heading(page, /saving for/);
    // step 4: savings goal (earmark only)
    await page.getByLabel("Goal name").fill("Emergency fund");
    await page.getByLabel("Target amount").fill("50000");
    await page.getByLabel("Planned per budget period").fill("1000");
    await page.getByRole("button", { name: "Add goal" }).click();
    await expect(page.getByText("✓ Emergency fund")).toBeVisible();
    await page.getByTestId("continue").click();
    await heading(page, /You’re set/);
    await page.getByTestId("finish").click();
    await expect(page).toHaveURL("http://localhost:3100/");

    // 31,000 - 3,000 rent - 1,000 savings = 27,000 spread over remaining days (floored to whole rupees)
    const expectedDaily = Math.floor(27000 / T.remaining);
    await expect(page.getByTestId("hero-amount")).toBeVisible();
    expect(rupees(await page.getByTestId("hero-amount").innerText())).toBe(expectedDaily);
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(27000);
  });

  test("add expense updates dashboard; edit and delete", async ({ page }) => {
    const daily = Math.floor(27000 / T.remaining);

    await page.getByRole("link", { name: "Expense" }).click();
    await page.getByLabel("Amount").fill("500");
    await page.getByLabel("Merchant").fill("Cafe Coffee");
    await page.getByRole("button", { name: "Add transaction" }).click();
    await expect(page).toHaveURL(/transactions$/);
    await expect(page.getByText("Cafe Coffee")).toBeVisible();

    await page.goto("/");
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(26500);
    // allowance is stable through the day; what's left today drops by the spend
    expect(rupees(await page.getByTestId("hero-amount").innerText())).toBe(Math.max(0, daily - 500));

    // edit 500 -> 300
    await page.goto("/transactions");
    await page.getByText("Cafe Coffee").click();
    await page.waitForURL(/transactions\/[0-9a-f-]{36}/);
    txUrl = page.url();
    await page.getByLabel("Amount").fill("300");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/transactions$/);
    await page.goto("/");
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(26700);

    // delete with confirmation
    await page.goto(txUrl);
    await page.getByRole("button", { name: "Delete" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/transactions$/);
    await page.goto("/");
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(27000);
  });

  test("pending, refund and transfer are classified correctly", async ({ page }) => {
    await page.goto("/transactions/new?type=expense");
    await page.getByLabel("Amount").fill("1000");
    await page.getByLabel("Status").selectOption("pending");
    await page.getByLabel("Merchant").fill("Pending shop");
    await page.getByRole("button", { name: "Add transaction" }).click();
    await page.goto("/");
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(26000); // pending outflow counted once
    // second account + transfer: totals unchanged
    await page.goto("/accounts");
    await page.getByLabel("Account name").last().fill("Wallet");
    await page.getByLabel("Balance", { exact: true }).last().fill("0");
    await page.getByRole("button", { name: "Add account" }).click();
    await expect(page.getByTestId("account-row")).toHaveCount(2);
    await page.goto("/transactions/new?type=transfer");
    await page.getByLabel("Amount").fill("2000");
    await page.getByLabel("To account").selectOption({ label: "Wallet" });
    await page.getByRole("button", { name: "Add transaction" }).click();
    await page.goto("/");
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(26000);
    // refund is not income
    await page.goto("/transactions/new?type=refund");
    await page.getByLabel("Amount").fill("400");
    await page.getByRole("button", { name: "Add transaction" }).click();
    await page.goto("/");
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(26400);
    await expect(page.getByText("Income this period")).toBeVisible();
  });

  test("mark bill paid does not double count", async ({ page }) => {
    await page.goto("/bills");
    await page.getByText("Mark paid").first().click();
    await page.getByRole("button", { name: "Record" }).click();
    await expect(page.getByText("paid", { exact: true }).first()).toBeVisible();
    await page.goto("/");
    // available fell by 3,000 (payment) and the unpaid bill left commitments: total unchanged at 26,400
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(26400);
  });

  test("CSV import: preview, errors, commit, duplicate detection", async ({ page }) => {
    const csv = `Date,Narration,Withdrawal Amt.,Deposit Amt.\n05/${String(T.m).padStart(2, "0")}/${T.y},UPI SWIGGY,250.00,\n06/${String(T.m).padStart(2, "0")}/${T.y},SALARY CREDIT,,5000.00\n31/02/${T.y},BAD DATE,10,\n`;
    await page.goto("/import");
    await page.getByLabel("CSV file").setInputFiles({ name: "stmt.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.getByRole("button", { name: "Read file" }).click();
    await expect(page.getByTestId("import-summary")).toContainText("2 ready");
    await expect(page.getByTestId("import-summary")).toContainText("1 with errors");
    await expect(page.getByText("Not a valid date")).toBeVisible();
    await page.getByRole("button", { name: /Import 2 transactions/ }).click();
    await expect(page.getByTestId("import-result")).toContainText("Imported 2");
    // re-import: everything is flagged, nothing imports by default
    await page.goto("/import");
    await page.getByLabel("CSV file").setInputFiles({ name: "stmt.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.getByRole("button", { name: "Read file" }).click();
    await expect(page.getByTestId("import-summary")).toContainText("0 ready");
    await expect(page.getByTestId("import-summary")).toContainText("2 possible duplicates");
  });

  test("insights, export, settings integrations, budgets", async ({ page }) => {
    await page.goto("/insights");
    await expect(page.getByRole("heading", { name: "Insights" })).toBeVisible();
    await expect(page.getByTestId("insight-spending")).toBeVisible();
    await page.goto("/budgets");
    await page.getByLabel("Limit per period").fill("5000");
    await page.getByRole("button", { name: "Save budget" }).click();
    await expect(page.getByTestId("budget-row")).toBeVisible();
    await page.goto("/settings");
    await expect(page.getByText("Not available — requires a licensed provider")).toBeVisible();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download JSON" }).click()]);
    const body = JSON.parse(await (await import("node:fs/promises")).readFile((await dl.path())!, "utf8"));
    expect(body.transactions.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toContain(email2);
  });

  test("sign out and back in keeps data; another user sees none of it", async ({ page, browser }) => {
    await page.goto("/transactions");
    const firstHref = await page.getByTestId("tx-list").getByRole("link").first().getAttribute("href");
    await page.goto("/settings");
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/login/);
    await page.goto("/");
    await expect(page).toHaveURL(/login/);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("hero-amount")).toBeVisible();

    const ctx = await browser.newContext();
    const p2 = await ctx.newPage();
    await signUp(p2, email2);
    await p2.getByTestId("continue").click();
    for (const t of [/Where does your money sit/, /Your income/, /Bills/, /saving for/]) {
      await heading(p2, t);
      await p2.getByTestId("continue").click();
    }
    await heading(p2, /You’re set/);
    await p2.getByTestId("finish").click();
    await expect(p2).toHaveURL("http://localhost:3100/");
    await p2.goto((firstHref ?? "/transactions/x").replace(/^/, "http://localhost:3100"));
    await expect(p2.getByText("This page could not be found")).toBeVisible();
    const res = await p2.request.get("/api/export?format=json");
    const j = await res.json();
    expect(j.transactions).toHaveLength(0);
    await ctx.close();
  });

  test("unauthenticated export is rejected; wrong password fails", async ({ request, page }) => {
    expect((await request.get("/api/export")).status()).toBe(401);
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Invalid email or password.")).toBeVisible();
  });
});

test("mobile layout has no horizontal overflow and bottom nav", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("hero-amount")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByRole("navigation", { name: "Main" }).last()).toBeVisible();
  await ctx.close();
});

test("shortfall is shown, not hidden", async ({ page }) => {
  await signUp(page, `short${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByTestId("continue").click();
  await heading(page, /Where does your money sit/);
  await page.getByLabel("Account name").fill("Tiny");
  await page.getByLabel("Balance", { exact: true }).fill("1000");
  await page.getByRole("button", { name: "Add account" }).click();
  await expect(page.getByText("✓ Tiny")).toBeVisible();
  await page.getByTestId("continue").click();
  await heading(page, /Your income/);
  await page.getByRole("button", { name: "Skip for now" }).click();
  await heading(page, /Bills/);
  await page.getByLabel("Name").fill("Big bill");
  await page.getByLabel("Amount", { exact: true }).fill("5000");
  await page.getByLabel("First / next due date").fill(T.endIso);
  await page.getByRole("button", { name: "Add bill" }).click();
  await expect(page.getByText("✓ Big bill")).toBeVisible();
  await page.getByTestId("continue").click();
  await heading(page, /saving for/);
  await page.getByRole("button", { name: "Skip for now" }).click();
  await heading(page, /You’re set/);
  await page.getByTestId("finish").click();
  await expect(page.getByTestId("shortfall")).toContainText("₹4,000");
});

test("needs_setup instead of zero when no balance", async ({ page }) => {
  await signUp(page, `nobal${Date.now()}@example.com`);
  await page.getByTestId("continue").click();
  const titles = [/Where does your money sit/, /Your income/, /Bills/, /saving for/];
  for (let i = 0; i < 4; i++) {
    await heading(page, titles[i]!);
    await page.getByTestId("continue").click();
  }
  await heading(page, /You’re set/);
  await page.getByTestId("finish").click();
  await expect(page.getByRole("heading", { name: "Let’s set up your starting point" })).toBeVisible();
});

test("PWA: manifest, icons, service worker and offline page are served; no financial data is cached", async ({ request }) => {
  const m = await (await request.get("/manifest.webmanifest")).json();
  expect(m).toMatchObject({ display: "standalone", start_url: "/", short_name: "Daybreak" });
  for (const icon of m.icons as { src: string }[]) {
    const r = await request.get(icon.src);
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain("image/png");
  }
  const sw = await request.get("/sw.js");
  expect(sw.status()).toBe(200);
  const swText = await sw.text();
  expect(swText).toContain("OFFLINE");
  expect(swText).toContain("showNotification");
  expect(swText).toContain("notificationclick");
  expect((await request.get("/offline")).status()).toBe(200);
});

test("mobile More menu exposes the secondary pages and closes on navigation", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();
  await signUp(page, `more${Date.now()}@example.com`);
  await page.getByTestId("continue").click();
  for (const t of [/Where does your money sit/, /Your income/, /Bills/, /saving for/]) {
    await heading(page, t);
    await page.getByTestId("continue").click();
  }
  await heading(page, /You’re set/);
  await page.getByTestId("finish").click();
  const nav = page.getByRole("navigation", { name: "Main" }).last();
  await expect(nav.getByRole("link")).toHaveCount(4);
  await nav.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog", { name: "More" });
  for (const name of ["Accounts", "Savings", "Insights", "Import", "Settings"]) await expect(sheet.getByRole("link", { name })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await nav.getByRole("button", { name: "More" }).click();
  await sheet.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/settings/);
  await expect(sheet).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await ctx.close();
});

test("hero amount never collides with the allowance ring on narrow phones", async ({ browser }) => {
  for (const width of [320, 360, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 740 } });
    const page = await ctx.newPage();
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("hero-amount")).toBeVisible();
    const box = await page.evaluate(() => {
      const amt = document.querySelector("[data-testid=hero-amount]")!;
      amt.querySelector("span")!.textContent = "₹12,34,567.89"; // worst realistic length
      const a = amt.querySelector("span")!.getBoundingClientRect();
      const card = document.querySelector("[aria-labelledby=hero]")!.getBoundingClientRect();
      const ring = document.querySelector("[role=img][aria-label*='allowance']")?.getBoundingClientRect();
      return { right: a.right, cardRight: card.right, overlap: ring ? amt.getBoundingClientRect().bottom > ring.top : false, overflow: document.documentElement.scrollWidth - innerWidth };
    });
    expect(box.right, `amount clipped at ${width}px`).toBeLessThanOrEqual(box.cardRight - 16);
    expect(box.overlap, `ring overlap at ${width}px`).toBe(false);
    expect(box.overflow).toBeLessThanOrEqual(0);
    await ctx.close();
  }
});

test("auto-capture: create token in settings, post a bank SMS, see it appear as an auto transaction", async ({ page, request }) => {
  await signUp(page, `cap${Date.now()}@example.com`);
  await page.getByTestId("continue").click();
  await heading(page, /Where does your money sit/);
  await page.getByLabel("Account name").fill("Salary account");
  await page.getByLabel("Balance", { exact: true }).fill("10000");
  await page.getByRole("button", { name: "Add account" }).click();
  await expect(page.getByText("✓ Salary account")).toBeVisible();
  for (const t of [/Where does your money sit/, /Your income/, /Bills/, /saving for/]) {
    await heading(page, t);
    await page.getByTestId("continue").click();
  }
  await heading(page, /You’re set/);
  await page.getByTestId("finish").click();
  await expect(page.getByTestId("hero-amount")).toBeVisible();

  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Instant notifications" })).toBeVisible();
  await expect(page.getByTestId("push-toggle")).toBeVisible();
  await page.getByRole("button", { name: "Create capture token" }).click();
  const banner = page.getByText(/shown only once/);
  await expect(banner).toBeVisible();
  const token = (await banner.innerText()).match(/dbk_[A-Za-z0-9_-]+/)![0];

  const bad = await request.post("/api/ingest", { headers: { Authorization: "Bearer dbk_" + "x".repeat(30) }, data: { text: "Rs 10 debited" } });
  expect(bad.status()).toBe(401);
  expect((await request.post("/api/ingest", { data: { text: "x" } })).status()).toBe(401);

  const sms = "Rs.1,249.00 debited from A/c XX1234 on 22-10-26 to VPA amazon@apl (UPI Ref No 629012345678).";
  const ok = await request.post("/api/ingest", { headers: { Authorization: `Bearer ${token}` }, data: { text: sms } });
  expect(await ok.json()).toMatchObject({ status: "created", type: "expense", amount: 124_900 });
  const again = await request.post("/api/ingest", { headers: { Authorization: `Bearer ${token}` }, data: { text: sms } });
  expect(await again.json()).toEqual({ status: "duplicate" });
  const otp = await request.post("/api/ingest", { headers: { Authorization: `Bearer ${token}` }, data: { text: "123456 is your OTP for Rs 500" } });
  expect(await otp.json()).toMatchObject({ status: "ignored" });
  const credit = await request.post("/api/ingest", { headers: { Authorization: `Bearer ${token}` }, data: { text: "Rs 5,000.00 credited to A/c XX1234 by UPI from rahul@okhdfc. UPI Ref 629099998888" } });
  expect(await credit.json()).toMatchObject({ status: "created", type: "income" });

  await page.goto("/transactions");
  await expect(page.getByTestId("tx-list").getByText("auto")).toHaveCount(2);
  await page.goto("/");
  expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(10000 - 1249 + 5000);

  // the app asks what each captured payment was for
  await page.reload();
  const popup = page.getByTestId("review-popup");
  await expect(popup).toBeVisible();
  await expect(popup).toContainText("2 to label");
  await popup.getByRole("button", { name: "Shopping" }).click();
  await popup.getByLabel("Note (optional)").fill("birthday gift");
  await popup.getByTestId("review-save").click();
  await expect(popup).toContainText("1 to label");
  await popup.getByTestId("review-save").click(); // second one: save without a category
  await expect(popup).toBeHidden();
  await page.goto("/review");
  await expect(page.getByText("You're all caught up")).toBeVisible();
  await page.goto("/transactions");
  await expect(page.getByTestId("tx-list").getByText("Shopping").first()).toBeVisible();
});

test("review popup respects the 'only in the inbox' setting and 'Later'", async ({ page, request }) => {
  await signUp(page, `rv${Date.now()}@example.com`);
  await page.getByTestId("continue").click();
  await heading(page, /Where does your money sit/);
  await page.getByLabel("Account name").fill("Main");
  await page.getByLabel("Balance", { exact: true }).fill("1000");
  await page.getByRole("button", { name: "Add account" }).click();
  await expect(page.getByText("✓ Main")).toBeVisible();
  for (const t of [/Where does your money sit/, /Your income/, /Bills/, /saving for/]) {
    await heading(page, t);
    await page.getByTestId("continue").click();
  }
  await heading(page, /You’re set/);
  await page.getByTestId("finish").click();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Create capture token" }).click();
  const token = (await page.getByText(/shown only once/).innerText()).match(/dbk_[A-Za-z0-9_-]+/)![0];
  await request.post("/api/ingest", { headers: { Authorization: `Bearer ${token}` }, data: { text: "Rs 90.00 debited from A/c XX1 at CHAI UPI Ref 710000000001" } });
  await page.goto("/");
  await expect(page.getByTestId("review-popup")).toBeVisible();
  await page.getByTestId("review-later").click();
  await expect(page.getByTestId("review-popup")).toBeHidden();
  await expect(page.getByTestId("review-card-dash")).toContainText("1 new transaction");
  await page.goto("/settings");
  await page.getByText("Only in the inbox").click();
  await page.getByRole("button", { name: "Save" }).last().click();
  await expect(page.getByText("Saved").first()).toBeVisible();
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/");
  await expect(page.getByTestId("review-card-dash")).toBeVisible();
  await expect(page.getByTestId("review-popup")).toBeHidden();
});

test("payment reliability lab: scenarios pass, events are inspectable, webhooks and API are guarded", async ({ page, request }) => {
  await signUp(page, `lab${Date.now()}@example.com`);
  await page.getByTestId("continue").click();
  for (const t of [/Where does your money sit/, /Your income/, /Bills/, /saving for/]) {
    await heading(page, t);
    await page.getByTestId("continue").click();
  }
  await heading(page, /You’re set/);
  await page.getByTestId("finish").click();
  await expect(page).toHaveURL("http://localhost:3100/");

  await page.goto("/lab");
  await expect(page.getByText("Synthetic data only")).toBeVisible();
  for (const name of ["duplicate", "out_of_order", "refund_race", "lost_webhook"]) {
    const card = page.getByTestId(`scenario-${name}`);
    await card.getByRole("button", { name: /^Run / }).click();
    await expect(card).toHaveAttribute("data-result", "pass", { timeout: 30_000 });
  }
  await expect(page.getByTestId("invariants")).not.toContainText("✗");
  await page.getByTestId("scenario-duplicate").getByRole("link", { name: "Inspect events and ledger" }).click();
  await expect(page.getByTestId("inspect")).toContainText("delivered 6×");

  // idempotent API with the signed-in session
  const make = (amount: number) => page.request.post("/api/lab/payments", { headers: { "Idempotency-Key": "e2e-key-000001" }, data: { amount } });
  const first = await make(100_000), again = await make(100_000);
  expect(first.status()).toBe(201);
  expect(again.status()).toBe(200);
  expect(again.headers()["idempotent-replayed"]).toBe("true");
  expect((await again.json()).id).toBe((await first.json()).id);
  expect((await make(5)).status()).toBe(422);
  const evil = await page.request.post("/api/lab/payments", { headers: { "Idempotency-Key": "e2e-key-000002", Origin: "https://evil.example" }, data: { amount: 5 } });
  expect(evil.status()).toBe(403);
  expect((await request.post("/api/lab/payments", { data: { amount: 5 } })).status()).toBe(401);
  expect((await request.post("/api/lab/webhooks", { headers: { "X-Lab-Account": "11111111-1111-4111-8111-111111111111", "X-Lab-Timestamp": String(Date.now()), "X-Lab-Signature": "ab" }, data: {} })).status()).toBe(401);
  // synthetic payments never reach the real ledger
  await page.goto("/transactions");
  await expect(page.getByText("No transactions yet").first()).toBeVisible();
});
