import { redirect } from "next/navigation";
import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { Field, Form, Submit } from "@/components/form";
import { AccountFields } from "@/features/accounts/AccountFields";
import { ScheduleFields } from "@/features/schedules/ScheduleFields";
import { onboardingStepAction, saveAccountAction, saveGoalAction, saveProfileAction, saveScheduleAction } from "@/server/actions";
import { Money } from "@/components/ui";
import { SUPPORTED_CURRENCIES } from "@/domain/finance/money";

export const metadata = { title: "Set up" };
export const dynamic = "force-dynamic";
const STEPS = ["Preferences", "Balance", "Income", "Bills", "Savings", "Done"];

function Nav({ step, canSkip = true }: { step: number; canSkip?: boolean }) {
  return (
    <div className="mt-6 flex flex-wrap gap-2 border-t border-line pt-4">
      {step > 0 && <form action={onboardingStepAction}><input type="hidden" name="step" value={step - 1} /><button className="btn-ghost">Back</button></form>}
      <form action={onboardingStepAction}><input type="hidden" name="step" value={step + 1} /><button className="btn-primary" data-testid="continue">{canSkip ? "Continue" : "Next"}</button></form>
      {canSkip && step > 0 && <form action={onboardingStepAction}><input type="hidden" name="step" value={step + 1} /><button className="btn-ghost">Skip for now</button></form>}
    </div>
  );
}

export default async function Onboarding() {
  const d = await withPage(async (c) => ({
    p: c.profile, today: c.today, cats: await getCategories(c),
    accounts: await c.tx.query<{ id: string; name: string; opening_balance_minor: number | null }>("SELECT id,name,opening_balance_minor FROM accounts ORDER BY created_at"),
    schedules: await c.tx.query<{ id: string; kind: string; name: string; amount_minor: number | null }>("SELECT id,kind,name,amount_minor FROM schedules WHERE active ORDER BY created_at"),
    goals: await c.tx.query<{ id: string; name: string }>("SELECT id,name FROM savings_goals WHERE NOT archived"),
  }));
  if (d.p.onboarding_done) redirect("/");
  const step = Math.min(d.p.onboarding_step, 5);
  const accOpts = d.accounts.map((a) => ({ id: a.id, name: a.name }));
  const list = (kind: string) => d.schedules.filter((s) => s.kind === kind);
  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <p className="font-display text-2xl text-lime">Daybreak</p>
      <ol className="my-6 flex gap-1" aria-label="Progress">{STEPS.map((s, i) => <li key={s} aria-current={i === step ? "step" : undefined} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-lime" : "bg-line"}`} title={s} />)}</ol>
      <div className="card" data-testid={`onboarding-step-${step}`}>
        {step === 0 && (<>
          <h1 className="font-display text-3xl">Welcome. Let’s personalise this.</h1>
          <p className="mb-5 mt-1 text-sm text-muted">We ask for your own numbers so the daily allowance reflects your real situation. Nothing leaves this app; you can skip optional parts and finish later.</p>
          <Form action={saveProfileAction}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="What should we call you?" name="displayName"><input id="displayName" name="displayName" defaultValue={d.p.display_name ?? ""} className="input" /></Field>
              <Field label="Currency" name="currency"><select id="currency" name="currency" defaultValue={d.p.currency} className="input">{SUPPORTED_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Timezone" name="timezone" hint="Decides when your day starts."><select id="timezone" name="timezone" defaultValue={d.p.timezone} className="input">{[...new Set([d.p.timezone, "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "UTC"])].map((z) => <option key={z}>{z}</option>)}</select></Field>
              <Field label="Budget period starts on day" name="budgetStartDay" hint="Many people use their salary day. 1 = calendar month."><input id="budgetStartDay" name="budgetStartDay" type="number" min={1} max={31} defaultValue={d.p.budget_start_day} className="input" /></Field>
            </div><div className="mt-4"><Submit>Save preferences</Submit></div>
          </Form><Nav step={0} /></>)}
        {step === 1 && (<>
          <h1 className="font-display text-3xl">Where does your money sit?</h1>
          <p className="mb-5 mt-1 text-sm text-muted">Your current balance is the starting point. It’s the one number we can’t guess — we never assume zero.</p>
          {d.accounts.length > 0 && <ul className="mb-4 space-y-1 text-sm">{d.accounts.map((a) => <li key={a.id}>✓ {a.name} — {a.opening_balance_minor === null ? "balance not set" : <Money minor={a.opening_balance_minor} currency={d.p.currency} />}</li>)}</ul>}
          <Form action={saveAccountAction} resetOnSuccess><AccountFields defaults={{ name: "", kind: "bank", balance: "", asOf: d.today, spendable: true }} today={d.today} /><div className="mt-4"><Submit>Add account</Submit></div></Form><Nav step={1} />
        </>)}
        {step === 2 && (<>
          <h1 className="font-display text-3xl">Your income</h1>
          <p className="mb-5 mt-1 text-sm text-muted">Monthly take-home and when it lands. Tick “confirmed” only if you’re sure it will arrive.</p>
          {list("income").length > 0 && <ul className="mb-4 space-y-1 text-sm">{list("income").map((s) => <li key={s.id}>✓ {s.name}</li>)}</ul>}
          <Form action={saveScheduleAction} resetOnSuccess><ScheduleFields kind="income" categories={d.cats} accounts={accOpts} d={{ name: "Salary", amount: "", frequency: "monthly", anchor: d.today, end: "", categoryId: "", accountId: "", estimate: false, confirmed: true }} /><div className="mt-4"><Submit>Add income</Submit></div></Form><Nav step={2} />
        </>)}
        {step === 3 && (<>
          <h1 className="font-display text-3xl">Bills & regular commitments</h1>
          <p className="mb-5 mt-1 text-sm text-muted">Rent, EMIs, subscriptions, utilities. Unpaid ones are set aside from your allowance. For varying bills, tick “amount varies” and give your best estimate.</p>
          {list("bill").length > 0 && <ul className="mb-4 space-y-1 text-sm">{list("bill").map((s) => <li key={s.id}>✓ {s.name}{s.amount_minor === null ? " (amount unknown)" : ""}</li>)}</ul>}
          <Form action={saveScheduleAction} resetOnSuccess><ScheduleFields kind="bill" categories={d.cats} accounts={accOpts} d={{ name: "", amount: "", frequency: "monthly", anchor: d.today, end: "", categoryId: "", accountId: "", estimate: false, confirmed: true }} /><div className="mt-4"><Submit>Add bill</Submit></div></Form><Nav step={3} />
        </>)}
        {step === 4 && (<>
          <h1 className="font-display text-3xl">Anything you’re saving for?</h1>
          <p className="mb-5 mt-1 text-sm text-muted">Optional. The amount you plan to set aside each period is reserved from your allowance until you actually move it.</p>
          {d.goals.length > 0 && <ul className="mb-4 space-y-1 text-sm">{d.goals.map((g) => <li key={g.id}>✓ {g.name}</li>)}</ul>}
          <Form action={saveGoalAction} resetOnSuccess>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Goal name" name="name"><input id="name" name="name" required className="input" /></Field>
              <Field label="Target amount" name="target"><input id="target" name="target" required inputMode="decimal" className="input" /></Field>
              <Field label="Planned per budget period" name="planned"><input id="planned" name="planned" required inputMode="decimal" defaultValue="0" className="input" /></Field>
              <Field label="Deadline (optional)" name="deadline"><input id="deadline" name="deadline" type="date" className="input" /></Field>
            </div>
            <input type="hidden" name="accountId" value="" /><Submit>Add goal</Submit></Form><Nav step={4} />
        </>)}
        {step === 5 && (<>
          <h1 className="font-display text-3xl">You’re set.</h1>
          <p className="mb-5 mt-1 text-sm text-muted">Anything you skipped can be completed from the app at any time. If a balance is missing, the dashboard will tell you instead of guessing.</p>
          <div className="flex gap-2"><form action={onboardingStepAction}><input type="hidden" name="step" value={4} /><button className="btn-ghost">Back</button></form>
            <form action={onboardingStepAction}><input type="hidden" name="step" value={5} /><input type="hidden" name="done" value="1" /><button className="btn-primary" data-testid="finish">Go to my dashboard</button></form></div>
        </>)}
      </div>
    </main>
  );
}
