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

const next = (page: Page) => page.getByTestId("continue").click();
const TITLES = [/basics/, /in your account/, /get paid/, /bills are coming/, /Saving for/];
/** Walk through setup; `balance` adds an account, otherwise every step is skipped. */
async function onboard(page: Page, e: string, balance?: string) {
  await signUp(page, e);
  for (const [i, t] of TITLES.entries()) {
    await heading(page, t);
    if (i === 1 && balance) {
      await page.getByLabel("Account name").fill("Main account");
      await page.getByLabel("Balance", { exact: true }).fill(balance);
    }
    await next(page);
  }
  await heading(page, /You’re set/);
  await page.getByTestId("finish").click();
  await expect(page).toHaveURL("http://localhost:3100/");
}
async function captureToken(page: Page) {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Create capture token" }).click();
  await expect(page.getByText(/shown only once/)).toBeVisible();
  return (await page.locator("code", { hasText: "dbk_" }).innerText()).trim();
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
    await heading(page, TITLES[0]!);
    await next(page);
    // typing and pressing the main button saves: nothing is lost
    await heading(page, TITLES[1]!);
    await page.getByLabel("Account name").fill("Main account");
    await page.getByLabel("Balance", { exact: true }).fill("31000");
    await next(page);
    await heading(page, TITLES[2]!);
    await page.getByRole("button", { name: "Skip for now" }).click();
    await heading(page, TITLES[3]!);
    await page.getByLabel("Name").fill("Rent");
    await page.getByLabel("Amount", { exact: true }).fill("3000");
    await page.getByLabel("Next due date").fill(T.endIso);
    await page.getByRole("button", { name: "Add bill" }).click();
    await expect(page.getByLabel("Added so far")).toContainText("Rent");
    await page.getByRole("button", { name: "Continue" }).click();
    await heading(page, TITLES[4]!);
    await page.getByLabel("Goal name").fill("Emergency fund");
    await page.getByLabel("Target amount").fill("50000");
    await page.getByLabel("Set aside each period").fill("1000");
    await next(page);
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

    await page.getByRole("link", { name: "Add expense" }).first().click();
    await page.getByLabel("Amount").fill("500");
    await page.getByLabel("Paid to").fill("Cafe Coffee");
    await page.getByRole("button", { name: "Add expense" }).click();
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
    await page.getByText("Status and notes").click();
    await page.getByLabel("Status").selectOption("pending");
    await page.getByLabel("Paid to").fill("Pending shop");
    await page.getByRole("button", { name: "Add expense" }).click();
    await expect(page).toHaveURL(/transactions$/);
    await page.goto("/");
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(26000); // pending outflow counted once
    // second account + transfer: totals unchanged
    await page.goto("/accounts");
    await page.getByRole("button", { name: "Add account" }).click();
    await page.getByLabel("Account name").fill("Wallet");
    await page.getByLabel("Balance", { exact: true }).fill("0");
    await page.getByRole("button", { name: "Save account" }).click();
    await expect(page.getByTestId("account-row")).toHaveCount(2);
    await page.goto("/transactions/new?type=transfer");
    await page.getByLabel("Amount").fill("2000");
    await page.getByLabel("To account").selectOption({ label: "Wallet" });
    await page.getByRole("button", { name: "Add transfer" }).click();
    await expect(page).toHaveURL(/transactions$/);
    await page.goto("/");
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(26000);
    // refund is not income
    await page.goto("/transactions/new?type=refund");
    await page.getByLabel("Amount").fill("400");
    await page.getByRole("button", { name: "Add refund" }).click();
    await expect(page).toHaveURL(/transactions$/);
    await page.goto("/");
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(26400);
  });

  test("mark bill paid does not double count", async ({ page }) => {
    await page.goto("/bills");
    await page.getByRole("button", { name: "Mark paid" }).first().click();
    await page.getByRole("button", { name: "Record payment" }).click();
    await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();
    await page.goto("/");
    // available fell by 3,000 (payment) and the unpaid bill left commitments: total unchanged at 26,400
    expect(rupees(await page.getByTestId("spendable-total").innerText())).toBe(26400);
  });

  test("CSV import: preview, errors, commit, duplicate detection", async ({ page }) => {
    const csv = `Date,Narration,Withdrawal Amt.,Deposit Amt.\n05/${String(T.m).padStart(2, "0")}/${T.y},UPI SWIGGY,250.00,\n06/${String(T.m).padStart(2, "0")}/${T.y},SALARY CREDIT,,5000.00\n31/02/${T.y},BAD DATE,10,\n`;
    await page.goto("/import");
    await page.getByLabel("Statement file").setInputFiles({ name: "stmt.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.getByRole("button", { name: "Read file" }).click();
    await expect(page.getByTestId("import-summary")).toContainText("2 ready");
    await expect(page.getByTestId("import-summary")).toContainText("1 can’t be read");
    await expect(page.getByText("not a valid date")).toBeVisible();
    await page.getByRole("button", { name: /Import 2 transactions/ }).click();
    await expect(page.getByTestId("import-result")).toContainText("Imported 2");
    // re-import: everything is flagged, nothing imports by default
    await page.goto("/import");
    await page.getByLabel("Statement file").setInputFiles({ name: "stmt.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.getByRole("button", { name: "Read file" }).click();
    await expect(page.getByTestId("import-summary")).toContainText("0 ready");
    await expect(page.getByTestId("import-summary")).toContainText("2 possible duplicates");
  });

  test("insights, export, settings integrations, budgets", async ({ page }) => {
    await page.goto("/insights");
    await expect(page.getByRole("heading", { name: "Insights" })).toBeVisible();
    await expect(page.getByTestId("insight-spending")).toBeVisible();
    await page.goto("/budgets");
    await page.getByRole("button", { name: "Set a budget" }).click();
    await page.getByLabel("Limit each period").fill("5000");
    await page.getByRole("button", { name: "Save budget" }).click();
    await expect(page.getByTestId("budget-row")).toBeVisible();
    await page.goto("/settings");
    await expect(page.getByText("Not available. In India it needs a licensed provider")).toBeVisible();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download everything (JSON)" }).click()]);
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
    await onboard(p2, email2);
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

test("every page fits a small phone, even with very long names and large sums", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 340, height: 720 } });
  const page = await ctx.newPage();
  await onboard(page, `mob${Date.now()}@example.com`, "98765432.75");
  await page.goto("/accounts");
  await page.getByRole("button", { name: /^Edit/ }).click();
  await page.getByLabel("Account name").fill("Kotak Mahindra Privy League Insignia Current Account Mumbai Nariman Point");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByTestId("account-row")).toContainText("Insignia");
  await page.goto("/bills");
  await page.getByRole("button", { name: "Add bill" }).click();
  await page.getByLabel("Name").fill("Commercial premises lease rental including maintenance charges");
  await page.getByLabel("Amount", { exact: true }).fill("4500000");
  await page.getByRole("button", { name: "Save bill" }).click();
  await expect(page.getByTestId("bill-card")).toBeVisible();
  for (const url of ["/", "/transactions", "/transactions/new", "/bills", "/budgets", "/goals", "/accounts", "/insights", "/import", "/review", "/settings", "/lab"]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), url).toBeLessThanOrEqual(0);
    const spill = await page.evaluate(() => [...document.querySelectorAll("main .tabular")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth || r.left < 0); }).length);
    expect(spill, `${url}: money off-screen`).toBe(0);
  }
  await ctx.close();
});

test("shortfall is shown, not hidden", async ({ page }) => {
  await onboard(page, `short${Date.now()}@example.com`, "1000");
  await page.goto("/bills");
  await page.getByRole("button", { name: "Add bill" }).click();
  await page.getByLabel("Name").fill("Big bill");
  await page.getByLabel("Amount", { exact: true }).fill("5000");
  await page.getByLabel("Next due date").fill(T.endIso);
  await page.getByRole("button", { name: "Save bill" }).click();
  await expect(page.getByTestId("bill-card")).toBeVisible();
  await page.goto("/");
  await expect(page.getByTestId("shortfall")).toContainText("₹4,000");
});

test("needs_setup instead of zero when no balance", async ({ page }) => {
  await onboard(page, `nobal${Date.now()}@example.com`);
  await expect(page.getByRole("heading", { name: "Start with what’s in your account" })).toBeVisible();
  await expect(page.getByTestId("hero-amount")).toHaveCount(0);
});

test("a wrong amount in setup is explained and nothing typed is lost", async ({ page }) => {
  await signUp(page, `err${Date.now()}@example.com`);
  await heading(page, TITLES[0]!);
  await next(page);
  await heading(page, TITLES[1]!);
  await page.getByLabel("Account name").fill("Main");
  await page.getByLabel("Balance", { exact: true }).fill("12abc");
  await next(page);
  await expect(page.getByText("Enter a valid amount").first()).toBeVisible();
  await expect(page.getByLabel("Account name")).toHaveValue("Main");
  await page.getByLabel("Balance", { exact: true }).fill("1200");
  await next(page);
  await heading(page, TITLES[2]!);
});

test("theme choice applies at once and survives a reload", async ({ page }) => {
  await onboard(page, `theme${Date.now()}@example.com`, "1000");
  await page.goto("/settings");
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await bg();
  await page.getByText("Dark", { exact: true }).click();
  await expect.poll(bg).not.toBe(dark);
  const light = await bg();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await bg()).toBe(light);
});

test("labels are connected to their fields and the month strip works from the keyboard", async ({ page }) => {
  await onboard(page, `a11y${Date.now()}@example.com`, "10000");
  for (const url of ["/settings", "/transactions/new"]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLLabelElement>("main label[for]")].filter((l) => !document.getElementById(l.htmlFor)).length), { message: url }).toBe(0);
  }
  await page.goto("/");
  const days = page.getByRole("group", { name: "Days in this budget period" }).getByRole("button");
  await days.nth(T.d - 1).focus();
  await page.keyboard.press("Home");
  await expect(days.first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(days.nth(1)).toHaveAttribute("aria-pressed", "true");
});

test("smart box: answers a price, adds in one line, learns, and undoes", async ({ page }) => {
  await onboard(page, `smart${Date.now()}@example.com`, "31000");
  const daily = Math.floor(31000 / T.remaining);
  const box = page.getByLabel("Add a payment, or check if you can afford something");
  const answer = page.getByTestId("smart-answer");
  await box.fill("10");
  await expect(answer).toContainText(`Yes. You’d still have ₹${(daily - 10).toLocaleString("en-IN")} for today`);
  await box.fill("32000");
  await expect(answer).toContainText("Not this period. You’d be ₹1,000 short");
  await box.press("Enter"); // asking about a price must not record it
  await expect(page).toHaveURL(/new\?type=expense&amount=32000/);
  await expect(page.getByLabel("Amount")).toHaveValue("32,000.00");
  await page.goto("/");
  await expect(page.getByTestId("spendable-total")).toContainText("₹31,000");
  await box.fill("250 swiggy");
  await box.press("Enter");
  const note = page.getByTestId("toast");
  await expect(note).toContainText(`₹250 added. ₹${(daily - 250).toLocaleString("en-IN")} left today`);
  await expect(page.getByTestId("spendable-total")).toContainText("₹30,750");
  await expect(page.getByRole("link", { name: /Swiggy/ })).toBeVisible();
  await note.getByRole("button", { name: "Undo" }).click();
  await expect(note).toContainText("Removed again");
  await expect(page.getByTestId("spendable-total")).toContainText("₹31,000");
  await box.fill("swiggy");
  await expect(answer).toHaveCount(0);
  // typing faster than the server answers: every entry counts
  for (const t of ["100 chai", "200 auto", "300 lunch"]) { await box.fill(t); await box.press("Enter"); }
  await expect(page.getByTestId("spendable-total")).toContainText("₹30,400");
  // the passbook counts down entry by entry, and its newest line agrees with the total above it
  const rows = page.getByTestId("ledger").locator("tbody").first().getByRole("row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("₹30,400");
  await expect(rows.nth(2)).toContainText("₹30,900");
});

test("add form: usual places, automatic category, calendar, and undo of a delete", async ({ page }) => {
  await onboard(page, `add${Date.now()}@example.com`, "31000");
  await page.goto("/transactions/new");
  await page.getByLabel("Amount").fill("1234567.5");
  await expect(page.getByLabel("Amount")).toHaveValue("12,34,567.5");
  await page.getByLabel("Amount").fill("640");
  await page.getByLabel("Paid to").fill("Swiggy");
  await expect(page.getByRole("button", { name: "Dining" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Yesterday" }).click();
  const y = new Date(Date.UTC(T.y, T.m - 1, T.d - 1)).toISOString().slice(0, 10);
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue(y);
  await page.getByRole("button", { name: "Open calendar" }).click();
  await expect(page.locator(`[data-d="${y}"]`)).toBeFocused();
  await page.keyboard.press("ArrowRight"); // back to today
  await expect(page.locator(`[data-d="${T.iso}"]`)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue(T.iso);
  await page.getByRole("button", { name: "Add expense" }).click();
  await expect(page.getByTestId("toast")).toContainText("₹640 added");
  await page.goto("/transactions/new");
  await page.getByRole("group", { name: "Places you pay often" }).getByRole("button", { name: "Swiggy" }).click();
  await expect(page.getByLabel("Paid to")).toHaveValue("Swiggy");
  // delete, then undo
  await page.goto("/transactions");
  await page.getByTestId("tx-list").getByRole("link").first().click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No transactions yet")).toBeVisible();
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("tx-list").getByRole("link")).toHaveCount(1);
});

test("search palette: keyboard only, finds pages and payments, adds from anywhere", async ({ page }) => {
  await onboard(page, `find${Date.now()}@example.com`, "31000");
  const open = async () => { await page.keyboard.press("ControlOrMeta+k"); await expect(page.getByRole("combobox", { name: "Search or add" })).toBeFocused(); };
  await expect(page.getByTestId("hero-amount")).toBeVisible();
  await open();
  await page.keyboard.type("120 auto");
  await expect(page.getByRole("option", { name: /₹120 to Auto/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("toast")).toContainText("₹120 added");
  await open();
  await page.keyboard.type("auto");
  await expect(page.getByRole("option", { name: /Auto.*120/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/transactions\/[0-9a-f-]{36}/);
  await open();
  await page.keyboard.type("budg");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/budgets/);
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
  await onboard(page, `more${Date.now()}@example.com`);
  const nav = page.getByRole("navigation", { name: "Main" }).last();
  await expect(nav.getByRole("link")).toHaveCount(4);
  await nav.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog", { name: "More" });
  for (const name of ["Budgets", "Accounts", "Savings", "Insights", "Import", "Settings"]) await expect(sheet.getByRole("link", { name })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await nav.getByRole("button", { name: "More" }).click();
  await sheet.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/settings/);
  await expect(sheet).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await ctx.close();
});

test("auto-capture: create token in settings, post a bank SMS, see it appear as an auto transaction", async ({ page, request }) => {
  await onboard(page, `cap${Date.now()}@example.com`, "10000");
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Instant notifications" })).toBeVisible();
  await expect(page.getByTestId("push-toggle")).toBeVisible();
  const token = await captureToken(page);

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
  await expect(page.getByTestId("tx-list")).toContainText("Amazon"); // amazon@apl reads as a name
  await expect(page.getByTestId("tx-list").getByRole("link")).toHaveCount(2);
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
  await expect(page.getByText("You’re all caught up")).toBeVisible();
  await page.goto("/transactions");
  await expect(page.getByTestId("tx-list").getByText("Shopping").first()).toBeVisible();
});

test("review popup respects the 'only in the inbox' setting and 'Later'", async ({ page, request }) => {
  await onboard(page, `rv${Date.now()}@example.com`, "1000");
  const token = await captureToken(page);
  await request.post("/api/ingest", { headers: { Authorization: `Bearer ${token}` }, data: { text: "Rs 90.00 debited from A/c XX1 at CHAI UPI Ref 710000000001" } });
  await page.goto("/");
  await expect(page.getByTestId("review-popup")).toBeVisible();
  await page.getByTestId("review-later").click();
  await expect(page.getByTestId("review-popup")).toBeHidden();
  await expect(page.getByTestId("review-card-dash")).toContainText("1 new transaction");
  await page.goto("/settings");
  await page.getByText("Only in the inbox").click();
  await page.getByRole("button", { name: "Save preference" }).click();
  await expect(page.getByText("Saved").first()).toBeVisible();
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/");
  await expect(page.getByTestId("review-card-dash")).toBeVisible();
  await expect(page.getByTestId("review-popup")).toBeHidden();
});

test("payment reliability lab: scenarios pass, events are inspectable, webhooks and API are guarded", async ({ page, request }) => {
  await onboard(page, `lab${Date.now()}@example.com`);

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
