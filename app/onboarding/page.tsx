import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { Field } from "@/components/form";
import { CurrencyProvider } from "@/components/currency";
import { Logo } from "@/components/logo";
import { Money } from "@/components/ui";
import { AccountFields } from "@/features/accounts/AccountFields";
import { ScheduleFields } from "@/features/schedules/ScheduleFields";
import { GoalFields } from "@/features/goal-fields";
import { StepForm } from "@/features/onboarding-step";
import { onboardingStepAction, saveAccountAction, saveGoalAction, saveProfileAction, saveScheduleAction } from "@/server/actions";
import { SUPPORTED_CURRENCIES } from "@/domain/finance/money";

export const metadata = { title: "Set up" };
export const dynamic = "force-dynamic";
const STEPS = ["About you", "Balance", "Income", "Bills", "Savings"];
const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "UTC"];

export default async function Onboarding() {
  const d = await withPage(async (c) => ({
    p: c.profile, today: c.today, cats: await getCategories(c),
    accounts: await c.tx.query<{ id: string; name: string; opening_balance_minor: number | null }>("SELECT id,name,opening_balance_minor FROM accounts ORDER BY created_at"),
    schedules: await c.tx.query<{ id: string; kind: string; name: string; amount_minor: number | null }>("SELECT id,kind,name,amount_minor FROM schedules WHERE active ORDER BY created_at"),
    goals: await c.tx.query<{ id: string; name: string; target_minor: number }>("SELECT id,name,target_minor FROM savings_goals WHERE NOT archived"),
  }));
  if (d.p.onboarding_done) redirect("/");
  const step = Math.min(d.p.onboarding_step, 5);
  const accOpts = d.accounts.map((a) => ({ id: a.id, name: a.name }));
  const of = (kind: string) => d.schedules.filter((s) => s.kind === kind);
  const blank = (name: string) => ({ name, amount: "", frequency: "monthly", anchor: d.today, end: "", categoryId: "", accountId: "", estimate: false, confirmed: true });
  const added = (items: { id: string; name: string; amount: number | null }[]) => items.length > 0 && (
    <ul className="mb-6 divide-y divide-line rounded-xl border border-line" aria-label="Added so far">{items.map((x) => (
      <li key={x.id} className="flex items-center gap-3 px-3.5 py-2.5"><Check size={18} className="shrink-0 text-positive" aria-hidden /><span className="min-w-0 flex-1 truncate font-medium">{x.name}</span>{x.amount === null ? <span className="text-sm text-caution">No amount</span> : <Money minor={x.amount} currency={d.p.currency} className="text-ink-2" />}</li>))}</ul>
  );
  const head = (title: string, text: string) => <><h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.015em]">{title}</h1><p className="mb-7 mt-2 text-ink-2">{text}</p></>;

  return (
    <CurrencyProvider currency={d.p.currency} today={d.today}>
      <main className="mx-auto w-full max-w-[36rem] px-5 py-6 sm:py-10">
        <Logo />
        {step < 5 && (
          <div className="mb-8 mt-8">
            <p className="mb-2 text-sm text-ink-2">Step {step + 1} of {STEPS.length}: <span className="font-medium text-ink">{STEPS[step]}</span></p>
            <ol className="flex gap-1.5" aria-hidden>{STEPS.map((s, i) => <li key={s} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-accent" : "bg-line-strong"}`} />)}</ol>
          </div>
        )}
        <div data-testid={`onboarding-step-${step}`}>
          {step === 0 && <>{head("First, the basics", "It takes about two minutes. You can skip parts and come back to them.")}
            <StepForm key={0} step={0} action={saveProfileAction}>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Your name" name="displayName" hint="Optional"><input name="displayName" autoComplete="given-name" defaultValue={d.p.display_name ?? ""} className="input" /></Field>
                <Field label="Budget starts on day" name="budgetStartDay" hint="Your salary day works well."><input name="budgetStartDay" type="number" inputMode="numeric" min={1} max={31} required defaultValue={d.p.budget_start_day} className="input" /></Field>
                <Field label="Currency" name="currency"><select name="currency" defaultValue={d.p.currency} className="input">{SUPPORTED_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
                <Field label="Timezone" name="timezone"><select name="timezone" defaultValue={d.p.timezone} className="input">{[...new Set([d.p.timezone, ...ZONES])].map((z) => <option key={z} value={z}>{z.replace("_", " ")}</option>)}</select></Field>
              </div>
            </StepForm></>}
          {step === 1 && <>{head("What’s in your account?", "This is the one number we can’t guess. Use the balance your bank app shows right now.")}
            {added(d.accounts.map((a) => ({ id: a.id, name: a.name, amount: a.opening_balance_minor })))}
            <StepForm key={1} step={1} action={saveAccountAction} keyField="name" addLabel="Add account" hasItems={d.accounts.length > 0}><AccountFields defaults={{ name: "", kind: "bank", balance: "", asOf: d.today, spendable: true }} today={d.today} /></StepForm></>}
          {step === 2 && <>{head("When do you get paid?", "We count it toward the month only if you say it’s certain.")}
            {added(of("income").map((s) => ({ id: s.id, name: s.name, amount: s.amount_minor })))}
            <StepForm key={2} step={2} action={saveScheduleAction} keyField="amount" addLabel="Add income" hasItems={of("income").length > 0}><ScheduleFields kind="income" categories={d.cats} accounts={accOpts} d={blank("Salary")} /></StepForm></>}
          {step === 3 && <>{head("What bills are coming?", "Rent, EMIs, electricity, subscriptions. We hold them back so you don’t spend that money by mistake.")}
            {added(of("bill").map((s) => ({ id: s.id, name: s.name, amount: s.amount_minor })))}
            <StepForm key={3} step={3} action={saveScheduleAction} keyField="name" addLabel="Add bill" hasItems={of("bill").length > 0}><ScheduleFields kind="bill" categories={d.cats} accounts={accOpts} d={blank("")} /></StepForm></>}
          {step === 4 && <>{head("Saving for something?", "We’ll set a little aside each period before working out your allowance.")}
            {added(d.goals.map((g) => ({ id: g.id, name: g.name, amount: g.target_minor })))}
            <StepForm key={4} step={4} action={saveGoalAction} keyField="name" addLabel="Add goal" hasItems={d.goals.length > 0}><GoalFields accounts={[]} d={{ name: "", target: "", planned: "", deadline: "", accountId: "", tracked: false }} /></StepForm></>}
          {step === 5 && (
            <div className="mt-10 rounded-[1.25rem] bg-hero p-7 text-hero-ink sm:p-10">
              <h1 className="text-3xl font-semibold leading-tight tracking-[-0.02em]">You’re set{d.p.display_name ? `, ${d.p.display_name}` : ""}</h1>
              <p className="mt-3 max-w-[44ch] text-hero-2">Add what you spend as you go and today’s number keeps itself up to date. You can change anything you entered later.</p>
              <div className="mt-8 flex flex-wrap items-center gap-2">
                <form action={onboardingStepAction}><input type="hidden" name="step" value={5} /><input type="hidden" name="done" value="1" /><button className="btn bg-hero-accent text-[#14210a]" data-testid="finish">See today’s number</button></form>
                <form action={onboardingStepAction}><input type="hidden" name="step" value={4} /><button className="btn text-hero-2 hover:text-hero-ink">Go back</button></form>
              </div>
            </div>
          )}
        </div>
      </main>
    </CurrencyProvider>
  );
}
