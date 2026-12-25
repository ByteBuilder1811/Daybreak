import { cookies, headers } from "next/headers";
import { asTheme, asTone, THEME_COOKIE, TONE_COOKIE } from "@/lib/theme";
import { ThemePicker, TonePicker } from "@/components/theme-picker";
import { Sheet } from "@/components/sheet";
import { CaptureToken } from "@/features/capture-token";
import { withPage } from "@/server/page";
import { listIngestTokens } from "@/server/ingest";
import { vapid, countSubscriptions } from "@/server/push";
import { PushToggle } from "@/components/push-toggle";
import { ActionButton } from "@/components/form";
import { PageHeader } from "@/components/ui";
import { Field, Form, Submit } from "@/components/form";
import { saveReviewModeAction, revokeIngestTokenAction, deleteAccountAction, saveProfileAction, signOutAction, signOutEverywhereAction, wipeFinancialDataAction } from "@/server/actions";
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
  const theme = asTheme((await cookies()).get(THEME_COOKIE)?.value);
  const code = "rounded-md bg-raised px-1.5 py-0.5 text-sm text-ink break-all";
  return (
    <div>
      <PageHeader title="Settings" subtitle={email} />
      <div className="divide-y divide-line">
        <Section id="ap" title="Appearance" text="Make it yours. Saved on this device."><div className="space-y-6"><ThemePicker initial={theme} /><TonePicker initial={asTone((await cookies()).get(TONE_COOKIE)?.value)} /></div></Section>

        <Section id="pf" title="You and your budget" text="Changes apply from now on. Past transactions keep their dates and currency.">
          <Form action={saveProfileAction}>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Your name" name="displayName"><input name="displayName" defaultValue={p.display_name ?? ""} maxLength={80} className="input" /></Field>
              <Field label="Budget starts on day" name="budgetStartDay" hint="Short months use their last day."><input name="budgetStartDay" type="number" inputMode="numeric" min={1} max={31} defaultValue={p.budget_start_day} className="input" /></Field>
              <Field label="Currency" name="currency"><select name="currency" defaultValue={p.currency} className="input">{SUPPORTED_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Timezone" name="timezone" hint="Decides when your day starts."><select name="timezone" defaultValue={p.timezone} className="input">{[...new Set([p.timezone, ...ZONES])].map((z) => <option key={z} value={z}>{z.replace("_", " ")}</option>)}</select></Field>
            </div>
            <Submit>Save changes</Submit>
          </Form>
        </Section>

        <Section id="cap" title="Record payments from bank SMS" text="Your bank texts you after each payment. Forward that text here and it’s added for you. One-time codes, failed payments and reminders are ignored.">
          {accounts.length === 0 ? <p className="text-ink-2">Add an account first, so we know where to put these payments.</p> : (
            <CaptureToken><div className="grid gap-5 sm:grid-cols-2">
              <Field label="Phone name" name="label"><input name="label" defaultValue="My phone" maxLength={60} className="input" /></Field>
              <Field label="Payments belong to" name="accountId"><select name="accountId" className="input">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
            </div></CaptureToken>
          )}
          {tokens.length > 0 && (
            <ul className="mt-6 divide-y divide-line rounded-[0.625rem] border border-line">{tokens.map((t) => (
              <li key={t.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2"><span className="min-w-0"><span className="block truncate font-medium">{t.label}</span><span className="text-sm text-muted">{t.revoked_at ? "Turned off" : t.last_used_at ? `Last used ${new Date(t.last_used_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: p.timezone })}` : "Not used yet"}</span></span>
                {!t.revoked_at && <ActionButton variant="quiet" action={revokeIngestTokenAction} fields={{ id: t.id }}>Turn off</ActionButton>}</li>))}</ul>
          )}
          <details className="mt-6"><summary className="link inline-block cursor-pointer">How to set it up on your phone</summary>
            <div className="mt-4 max-w-[65ch] space-y-4 text-ink-2">
              <p><strong className="font-semibold text-ink">Android.</strong> In MacroDroid or Tasker, make a rule: when an SMS arrives from your bank (HDFCBK, SBIINB, ICICIB), send an HTTP POST with the message as the body.</p>
              <p><strong className="font-semibold text-ink">iPhone.</strong> In Shortcuts, add an Automation for Message, containing “debited” or “credited”, then Get Contents of URL with method POST.</p>
              <dl className="space-y-3">
                <div><dt className="text-sm text-muted">Address</dt><dd><code className={code}>{origin}/api/ingest</code></dd></div>
                <div><dt className="text-sm text-muted">Header</dt><dd><code className={code}>Authorization: Bearer your-token</code></dd></div>
                <div><dt className="text-sm text-muted">Body</dt><dd>The message text, with content type <code className={code}>text/plain</code></dd></div>
              </dl>
              <p>The address must be reachable from your phone over HTTPS. The token can only add transactions to the account you chose. It can’t read anything.</p>
            </div></details>
        </Section>

        <Section id="pn" title="Instant notifications" text="Hear about a payment the moment it’s recorded, even with the app closed. The amount and payee will show on your lock screen.">
          <PushToggle publicKey={vapid().publicKey} />
          {devices > 0 && <p className="mt-3 text-sm text-muted">{devices} {devices === 1 ? "device" : "devices"} turned on</p>}
        </Section>

        <Section id="rv" title="Asking what a payment was for" text="Recorded payments wait in Review until you label them.">
          <Form action={saveReviewModeAction}>
            <div className="divide-y divide-line rounded-[0.625rem] border border-line">{([["instant", "Right away", "Ask whenever you open the app"], ["daily", "Once a day", "Ask in the evening, after 8 pm"], ["off", "Only in the inbox", "Never interrupt, just keep a list"]] as const).map(([v, t, d]) => (
              <label key={v} className="flex cursor-pointer items-start gap-3 px-4 py-3"><input type="radio" name="mode" value={v} defaultChecked={p.review_mode === v} className="mt-0.5 size-5 shrink-0" /><span><span className="block font-medium">{t}</span><span className="block text-sm text-muted">{d}</span></span></label>))}</div>
            <Submit variant="ghost">Save preference</Submit>
          </Form>
        </Section>

        <Section id="data" title="Your data" text="Kept in this app’s database, separated from other users, and never sent to third parties.">
          <div className="flex flex-wrap gap-2"><a className="btn-ghost" href="/api/export?format=csv" download>Download transactions (CSV)</a><a className="btn-ghost" href="/api/export?format=json" download>Download everything (JSON)</a></div>
          <dl className="mt-6 space-y-3 text-[0.9375rem]">
            <div><dt className="font-medium">Direct bank connection</dt><dd className="text-ink-2">Not available. In India it needs a licensed provider. Use SMS or a statement import.</dd></div>
            <div><dt className="font-medium">AI features</dt><dd className="text-ink-2">Off. Nothing in Daybreak depends on them.</dd></div>
          </dl>
          {integ.length === 0 && <p className="mt-4 text-sm text-muted">We never ask for bank passwords, UPI PINs or one-time codes.</p>}
        </Section>

        <Section id="out" title="Sign out">
          <div className="flex flex-wrap gap-2"><form action={signOutAction}><button className="btn-ghost">Sign out</button></form><form action={signOutEverywhereAction}><button className="btn-quiet">Sign out on all devices</button></form></div>
        </Section>

        <Section id="del" title="Delete" text="Download your data first. Neither of these can be undone.">
          <div className="flex flex-wrap gap-2">
            <Sheet trigger="Clear my finances" triggerClass="btn-danger" title="Clear all financial data?" description="Accounts, transactions, bills, goals and budgets are removed. You keep your login and start over.">
              <Form action={wipeFinancialDataAction}><Field label="Type DELETE to confirm" name="confirm"><input name="confirm" autoComplete="off" autoCapitalize="characters" required className="input" /></Field><Submit variant="danger" className="w-full">Clear my finances</Submit></Form></Sheet>
            <Sheet trigger="Delete my account" triggerClass="btn-danger" title="Delete your account?" description="Your login and everything in it are removed for good.">
              <Form action={deleteAccountAction}><Field label="Type DELETE to confirm" name="confirm"><input name="confirm" autoComplete="off" autoCapitalize="characters" required className="input" /></Field><Submit variant="danger" className="w-full">Delete my account</Submit></Form></Sheet>
          </div>
        </Section>
      </div>
    </div>
  );
}

function Section({ id, title, text, children }: { id: string; title: string; text?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`${id}-h`} className="grid gap-x-10 gap-y-4 py-8 first:pt-2 md:grid-cols-[17rem_minmax(0,1fr)]">
      <div><h2 id={`${id}-h`} className="text-lg font-semibold leading-snug">{title}</h2>{text && <p className="mt-1 text-[0.9375rem] text-ink-2">{text}</p>}</div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
