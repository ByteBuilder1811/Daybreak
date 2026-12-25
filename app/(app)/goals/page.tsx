import { DateInput } from "@/components/date-input";
import { PiggyBank, Plus } from "lucide-react";
import { withPage } from "@/server/page";
import { loadFinance } from "@/server/data";
import { toInputString } from "@/domain/finance/money";
import { Empty, Money, PageHeader, Progress } from "@/components/ui";
import { ConfirmButton, Field, Form, Submit } from "@/components/form";
import { Sheet } from "@/components/sheet";
import { MoneyInput } from "@/components/currency";
import { GoalFields } from "@/features/goal-fields";
import { archiveGoalAction, contributeAction, saveGoalAction } from "@/server/actions";
import { date } from "@/lib/format";

export const metadata = { title: "Savings" };
export const dynamic = "force-dynamic";

export default async function Goals() {
  const data = await withPage(async (c) => {
    const l = await loadFinance(c.tx, c.uid, c.profile, c.today);
    const goals = await c.tx.query<{ id: string; name: string; target_minor: number; deadline: string | null; planned_per_period_minor: number; account_id: string | null; tracked_separately: boolean; saved: number }>(
      `SELECT g.*, COALESCE((SELECT sum(t.amount_minor) FROM transactions t WHERE t.goal_id=g.id AND t.type='transfer' AND t.status<>'reversed' AND t.txn_date <= $1),0)::bigint AS saved
       FROM savings_goals g WHERE NOT archived ORDER BY created_at`, [c.today]);
    return { l, goals, cur: c.profile.currency, today: c.today };
  });
  const { cur } = data;
  const accts = data.l.input.accounts.filter((a) => !a.archived);
  const add = (
    <Sheet trigger={<><Plus size={18} aria-hidden />New goal</>} triggerClass="btn-primary" title="New savings goal">
      <Form action={saveGoalAction}><GoalFields accounts={accts} d={{ name: "", target: "", planned: "", deadline: "", accountId: "", tracked: false }} /><Submit className="w-full">Create goal</Submit></Form>
    </Sheet>
  );
  return (
    <div className="mx-auto max-w-[52rem]">
      <PageHeader title="Savings" subtitle="Saved counts only money you’ve really moved" actions={add} />
      {data.goals.length === 0 ? <Empty icon={PiggyBank} title="No goals yet">An emergency fund is a good first one. We’ll hold back a little each period so it actually happens.</Empty> : (
        <ul className="grid gap-4 md:grid-cols-2">{data.goals.map((g) => {
          const from = accts.filter((a) => a.id !== g.account_id);
          const pct = Math.floor((g.saved / g.target_minor) * 100);
          return (
            <li key={g.id} className="card flex flex-col" data-testid="goal-card">
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{g.name}</h2>
                <Sheet trigger="Edit" triggerClass="btn-quiet -mr-2 -mt-2" triggerLabel={`Edit ${g.name}`} title={`Edit ${g.name}`}>
                  <Form action={saveGoalAction}><input type="hidden" name="id" value={g.id} />
                    <GoalFields accounts={accts} d={{ name: g.name, target: toInputString(g.target_minor, cur), planned: toInputString(g.planned_per_period_minor, cur), deadline: g.deadline ?? "", accountId: g.account_id ?? "", tracked: g.tracked_separately }} /><Submit className="w-full">Save changes</Submit></Form>
                  <div className="mt-4 flex justify-center"><ConfirmButton variant="quiet" action={archiveGoalAction} fields={{ id: g.id }} label="Archive goal" confirmLabel="Archive" title={`Archive ${g.name}?`} message="It stops holding money back from your allowance. Past transfers stay in your history." /></div>
                </Sheet>
              </div>
              <p className="mt-2 text-3xl font-semibold leading-none tracking-[-0.02em]"><Money minor={g.saved} currency={cur} /></p>
              <p className="mt-1.5 text-sm text-muted">of <Money minor={g.target_minor} currency={cur} />{g.saved > 0 && `, ${pct}% there`}</p>
              <div className="my-4"><Progress value={g.saved / g.target_minor} label={`${g.name} progress`} /></div>
              <p className="mb-5 text-[0.9375rem] text-ink-2">{g.planned_per_period_minor > 0 ? <>Holding back <Money minor={g.planned_per_period_minor} currency={cur} /> each period</> : "Nothing held back each period"}{g.deadline && `, by ${date(g.deadline)}`}</p>
              <div className="mt-auto">
                {g.account_id && from.length > 0 ? (
                  <Sheet trigger="Move money in" triggerClass="btn-ghost w-full" title={`Add to ${g.name}`} description="Records a transfer you’ve made in your bank app. We don’t move money for you.">
                    <Form action={contributeAction}><input type="hidden" name="id" value={g.id} />
                      <Field label="Amount" name="amount"><MoneyInput big name="amount" required /></Field>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field label="From" name="fromAccountId"><select name="fromAccountId" className="input">{from.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
                        <Field label="Date" name="date"><DateInput name="date" max={data.today} defaultValue={data.today} /></Field>
                      </div>
                      <Submit className="w-full">Record transfer</Submit></Form>
                  </Sheet>
                ) : <p className="text-sm text-muted">{g.account_id ? "Add another account to move money from." : "To record money you’ve moved, edit this goal and choose the account that holds it."}</p>}
              </div>
            </li>
          );
        })}</ul>
      )}
    </div>
  );
}
