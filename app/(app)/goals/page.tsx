import { withPage } from "@/server/page";
import { loadFinance } from "@/server/data";
import { Badge, Empty, Money, PageHeader, Progress } from "@/components/ui";
import { Checkbox, ConfirmButton, Field, Form, Submit } from "@/components/form";
import { toInputString } from "@/domain/finance/money";
import { archiveGoalAction, contributeAction, saveGoalAction } from "@/server/actions";

export const metadata = { title: "Savings goals" };
export const dynamic = "force-dynamic";

function GoalFields({ accounts, d }: { accounts: { id: string; name: string }[]; d: { name: string; target: string; planned: string; deadline: string; accountId: string; tracked: boolean } }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Goal name" name="name"><input id="name" name="name" required maxLength={80} defaultValue={d.name} className="input" /></Field>
      <Field label="Target amount" name="target"><input id="target" name="target" required inputMode="decimal" defaultValue={d.target} className="input" /></Field>
      <Field label="Planned per budget period" name="planned" hint="An intention, not money moved. It is reserved from your safe-to-spend until you actually move it."><input id="planned" name="planned" required inputMode="decimal" defaultValue={d.planned || "0"} className="input" /></Field>
      <Field label="Deadline (optional)" name="deadline"><input id="deadline" name="deadline" type="date" defaultValue={d.deadline} className="input" /></Field>
      <Field label="Savings account holding the money" name="accountId"><select id="accountId" name="accountId" defaultValue={d.accountId} className="input"><option value="">None (earmark only)</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
      <div className="self-end"><Checkbox name="trackedSeparately" defaultChecked={d.tracked} label="Money is tracked separately" hint="Tick only if the money sits in its own account that you don’t spend from. Otherwise it’s just reserved, not removed from your balance." /></div>
    </div>
  );
}

export default async function Goals() {
  const data = await withPage(async (c) => {
    const l = await loadFinance(c.tx, c.uid, c.profile, c.today);
    const goals = await c.tx.query<{ id: string; name: string; target_minor: number; deadline: string | null; planned_per_period_minor: number; account_id: string | null; tracked_separately: boolean; saved: number }>(
      `SELECT g.*, COALESCE((SELECT sum(t.amount_minor) FROM transactions t WHERE t.goal_id=g.id AND t.type='transfer' AND t.status<>'reversed' AND t.txn_date <= $1),0)::bigint AS saved
       FROM savings_goals g WHERE NOT archived ORDER BY created_at`, [c.today]);
    return { l, goals, cur: c.profile.currency, today: c.today };
  });
  const accts = data.l.input.accounts.filter((a) => !a.archived);
  return (
    <div className="space-y-6">
      <PageHeader title="Savings goals" subtitle="“Planned” is an intention. “Saved” only counts money you actually moved to the goal’s account." />
      {data.goals.length === 0 && <Empty title="No goals yet">Create one below — e.g. an emergency fund.</Empty>}
      <ul className="space-y-3">
        {data.goals.map((g) => (
          <li key={g.id} className="card" data-testid="goal-card">
            <div className="flex flex-wrap justify-between gap-2"><p className="font-medium">{g.name} {g.tracked_separately ? <Badge tone="ok">tracked separately</Badge> : <Badge>earmark only</Badge>}</p>
              <p className="text-sm text-muted"><Money minor={g.saved} currency={data.cur} /> saved of <Money minor={g.target_minor} currency={data.cur} /></p></div>
            <div className="my-3"><Progress value={g.saved / g.target_minor} label={`${g.name} progress`} /></div>
            <p className="text-xs text-muted">Planned each period: <Money minor={g.planned_per_period_minor} currency={data.cur} />{g.deadline ? ` · by ${g.deadline}` : ""}</p>
            {g.account_id ? (
              <Form action={contributeAction} className="mt-3 flex flex-wrap items-end gap-3" resetOnSuccess><input type="hidden" name="id" value={g.id} />
                <Field label="Move amount" name="amount"><input id="amount" name="amount" required inputMode="decimal" className="input w-32" /></Field>
                <Field label="From" name="fromAccountId"><select id="fromAccountId" name="fromAccountId" className="input">{accts.filter((a) => a.id !== g.account_id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
                <input type="hidden" name="date" value={data.today} /><Submit>Record transfer</Submit></Form>
            ) : <p className="mt-2 text-xs text-muted">Link a savings account to record actual contributions.</p>}
            <details className="mt-3"><summary className="cursor-pointer text-sm text-lime">Edit</summary>
              <Form action={saveGoalAction} className="mt-3 space-y-4"><input type="hidden" name="id" value={g.id} />
                <GoalFields accounts={accts} d={{ name: g.name, target: toInputString(g.target_minor, data.cur), planned: toInputString(g.planned_per_period_minor, data.cur), deadline: g.deadline ?? "", accountId: g.account_id ?? "", tracked: g.tracked_separately }} /><Submit>Save</Submit></Form>
              <div className="mt-3"><ConfirmButton action={archiveGoalAction} fields={{ id: g.id }} label="Archive goal" confirmLabel="Archive" title={`Archive “${g.name}”?`} message="The goal stops reserving money. Past transfers stay in your history." /></div>
            </details>
          </li>
        ))}
      </ul>
      <section className="card"><h2 className="mb-3 font-medium">New goal</h2>
        <Form action={saveGoalAction} resetOnSuccess><GoalFields accounts={accts} d={{ name: "", target: "", planned: "", deadline: "", accountId: "", tracked: false }} /><Submit>Create goal</Submit></Form></section>
    </div>
  );
}
