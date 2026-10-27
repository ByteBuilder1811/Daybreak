import { headers } from "next/headers";
import { withPage } from "@/server/page";
import { listIngestTokens } from "@/server/ingest";
import { vapid, countSubscriptions } from "@/server/push";
import { PushToggle } from "@/components/push-toggle";
import { ActionButton } from "@/components/form";
import { PageHeader } from "@/components/ui";
import { Field, Form, Submit } from "@/components/form";
import { saveReviewModeAction, createIngestTokenAction, revokeIngestTokenAction, deleteAccountAction, saveProfileAction, signOutAction, signOutEverywhereAction, wipeFinancialDataAction } from "@/server/actions";
import { SUPPORTED_CURRENCIES } from "@/domain/finance/money";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";
const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "America/Los_Angeles", "Australia/Sydney", "UTC"];

export default async function Settings() {
  const { p, email, integ, accounts, userId } = await withPage(async (c) => ({ p: c.profile, email: c.email, userId: c.uid, integ: await c.tx.query<{ provider: string; status: string }>("SELECT provider,status FROM integration_connections"), accounts: await c.tx.query<{ id: string; name: string }>("SELECT id,name FROM accounts WHERE NOT archived ORDER BY created_at") }));
  const tokens = await listIngestTokens(userId);
  const devices = await countSubscriptions(userId);
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Settings" subtitle={email} />
      <section className="card"><h2 className="mb-3 font-medium">Profile & preferences</h2>
        <Form action={saveProfileAction}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Display name" name="displayName"><input id="displayName" name="displayName" defaultValue={p.display_name ?? ""} maxLength={80} className="input" /></Field>
            <Field label="Currency" name="currency" hint="Used for display and new records. Existing records keep their stored currency."><select id="currency" name="currency" defaultValue={p.currency} className="input">{SUPPORTED_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Timezone" name="timezone" hint="Decides what “today” means. Changing it affects future calculations only."><select id="timezone" name="timezone" defaultValue={p.timezone} className="input">{[...new Set([p.timezone, ...ZONES])].map((z) => <option key={z}>{z}</option>)}</select></Field>
            <Field label="Budget period starts on day" name="budgetStartDay" hint="1–31 (short months use their last day). Takes effect for the current and future periods; history is unchanged."><input id="budgetStartDay" name="budgetStartDay" type="number" min={1} max={31} defaultValue={p.budget_start_day} className="input" /></Field>
          </div><div className="mt-4"><Submit>Save settings</Submit></div>
        </Form></section>
      <section className="card"><h2 className="mb-3 font-medium">Your data</h2>
        <p className="mb-3 text-sm text-muted">Export everything we store about your finances.</p>
        <div className="flex flex-wrap gap-2"><a className="btn-ghost" href="/api/export?format=json" download>Download JSON</a><a className="btn-ghost" href="/api/export?format=csv" download>Download transactions CSV</a></div></section>
      <section className="card" aria-labelledby="cap-h"><h2 id="cap-h" className="mb-1 font-medium">Auto-capture from bank alerts</h2>
        <p className="mb-4 text-sm text-muted">Your bank texts you after every payment or credit. Forward that SMS to Daybreak and it becomes a transaction automatically. Only completed debits and credits are recorded — OTPs, failed payments and reminders are ignored. Duplicates are skipped using the bank reference.</p>
        <Form action={createIngestTokenAction}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Label" name="label"><input id="label" name="label" defaultValue="My phone" maxLength={60} className="input" /></Field>
            <Field label="Alerts belong to account" name="accountId"><select id="accountId" name="accountId" className="input">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          </div><div className="mt-4"><Submit>Create capture token</Submit></div>
        </Form>
        {tokens.length > 0 && (
          <ul className="mt-4 divide-y divide-line/60 text-sm">{tokens.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2"><span>{t.label} <span className="text-xs text-muted">· {t.revoked_at ? "revoked" : t.last_used_at ? `last used ${new Date(t.last_used_at).toLocaleString("en-IN")}` : "never used"}</span></span>
              {!t.revoked_at && <ActionButton action={revokeIngestTokenAction} fields={{ id: t.id }}>Revoke</ActionButton>}</li>))}</ul>
        )}
        <details className="mt-4 text-sm"><summary className="cursor-pointer text-lime">How to set it up on your phone</summary>
          <div className="mt-3 space-y-3 text-muted">
            <p><strong className="text-cream">Endpoint:</strong> <code className="break-all rounded bg-ink-900 px-1.5 py-0.5 text-xs text-cream">POST {origin}/api/ingest</code><br />Header <code className="text-xs text-cream">Authorization: Bearer &lt;your token&gt;</code>, JSON body <code className="text-xs text-cream">{`{"text": "<the SMS text>"}`}</code></p>
            <p><strong className="text-cream">Android:</strong> install an automation app such as MacroDroid or Tasker. Trigger: “SMS received” from your bank’s sender (e.g. HDFCBK, SBIINB, ICICIB). Action: “HTTP request” (POST) with the header and body above, using the message text variable.</p>
            <p><strong className="text-cream">iPhone:</strong> Shortcuts → Automation → Message (filter by your bank’s sender) → Get contents of URL (POST, same header and body). Set it to run immediately if your iOS version offers that.</p>
            <p>The endpoint needs a public HTTPS address; with a temporary tunnel it only works while the host computer is on. Your token only adds transactions to the chosen account — it can’t read anything. Revoke it here any time.</p>
          </div></details>
      </section>
      <section className="card" aria-labelledby="pn-h"><h2 id="pn-h" className="mb-1 font-medium">Instant notifications</h2>
        <p className="mb-3 text-sm text-muted">Get a phone notification the moment a payment or credit is detected — even when Daybreak is closed. Tap it to say what it was for. {devices > 0 ? `${devices} device${devices === 1 ? "" : "s"} subscribed.` : ""}</p>
        <PushToggle publicKey={vapid().publicKey} />
        <p className="mt-3 text-xs text-muted">The notification text (amount and merchant) is encrypted to your device, but it will show on your lock screen. Turn notifications off here if you don’t want that.</p></section>
      <section className="card" aria-labelledby="rv-h"><h2 id="rv-h" className="mb-1 font-medium">Asking what a payment was for</h2>
        <p className="mb-3 text-sm text-muted">Transactions captured from bank alerts are flagged until you label them. Choose how you want to be asked — the Review inbox always lists everything pending.</p>
        <Form action={saveReviewModeAction}>
          <div className="space-y-2 text-sm">{([["instant", "Right away", "A popup appears whenever you open the app and something is waiting."], ["daily", "Once a day", "One popup in the evening (after 8 pm) covering the whole day."], ["off", "Only in the inbox", "No popups; use the Review page when you like."]] as const).map(([v, t, d]) => (
            <label key={v} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3"><input type="radio" name="mode" value={v} defaultChecked={p.review_mode === v} className="mt-1 accent-lime" /><span><span className="font-medium">{t}</span><span className="block text-xs text-muted">{d}</span></span></label>))}</div>
          <div className="mt-3"><Submit>Save</Submit></div>
        </Form></section>
      <section className="card"><h2 className="mb-3 font-medium">Integrations</h2>
        <ul className="space-y-2 text-sm"><li className="flex justify-between"><span>Automatic bank sync (Account Aggregator)</span><span className="text-muted">Not available — requires a licensed provider and approval. Use CSV import.</span></li>
          <li className="flex justify-between"><span>AI spending explanations</span><span className="text-muted">Off — not configured. The app works fully without it.</span></li></ul>
        {integ.length === 0 && <p className="mt-2 text-xs text-muted">No external connections. We never ask for bank passwords, UPI PINs or OTPs.</p>}</section>
      <section className="card"><h2 className="mb-3 font-medium">Privacy</h2>
        <p className="text-sm text-muted">Your numbers are stored in this app’s database, isolated per user with row-level security, and are never sent to third parties. Logs do not contain transaction details. Daybreak provides budgeting estimates, not financial advice.</p></section>
      <section className="card"><h2 className="mb-3 font-medium">Session</h2>
        <div className="flex flex-wrap gap-2"><form action={signOutAction}><button className="btn-ghost">Sign out</button></form><form action={signOutEverywhereAction}><button className="btn-ghost">Sign out on all devices</button></form></div></section>
      <section className="card border-danger/30"><h2 className="mb-3 font-medium text-danger">Danger zone</h2>
        <Form action={wipeFinancialDataAction}><p className="text-sm text-muted">Delete all accounts, transactions, bills, goals and budgets, keeping your login. Type DELETE to confirm.</p>
          <input name="confirm" aria-label="Type DELETE to confirm" className="input" placeholder="DELETE" autoComplete="off" /><Submit variant="danger">Delete financial data</Submit></Form>
        <div className="mt-6"><Form action={deleteAccountAction}><p className="text-sm text-muted">Permanently delete your account and everything in it. Type DELETE to confirm.</p>
          <input name="confirm" aria-label="Type DELETE to delete account" className="input" placeholder="DELETE" autoComplete="off" /><Submit variant="danger">Delete my account</Submit></Form></div></section>
    </div>
  );
}
