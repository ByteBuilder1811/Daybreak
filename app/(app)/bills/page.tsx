import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { loadFinance } from "@/server/data";
import { activeTransactions, effectiveState } from "@/domain/finance/engine";
import { Badge, Empty, Money, PageHeader } from "@/components/ui";
import { ActionButton, ConfirmButton, Field, Form, Submit } from "@/components/form";
import { cancelScheduleAction, saveScheduleAction, settleOccurrenceAction, skipOccurrenceAction, undoOccurrenceAction } from "@/server/actions";
import { ScheduleFields } from "@/features/schedules/ScheduleFields";
import { toInputString } from "@/domain/finance/money";
import { addDays } from "@/domain/finance/dates";

export const metadata = { title: "Bills & income" };
export const dynamic = "force-dynamic";
const fmt = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default async function Bills() {
  const data = await withPage(async (c) => {
    const l = await loadFinance(c.tx, c.uid, c.profile, c.today);
    const occ = await c.tx.query<{ id: string; schedule_id: string; due_date: string; amount_minor: number | null; status: string; txn_id: string | null }>(
      "SELECT id, schedule_id, due_date, amount_minor, status, txn_id FROM schedule_occurrences ORDER BY due_date");
    return { l, occ, cats: await getCategories(c), cur: c.profile.currency, today: c.today };
  });
  const { l, today, cur } = data;
  const active = activeTransactions(l.input.transactions);
  const accounts = l.input.accounts.filter((a) => !a.archived);
  const horizon = addDays(today, 45);
  const sched = new Map(l.schedules.map((s) => [s.id, s]));
  const txStatus = new Map(l.input.transactions.map((t) => [t.id, t.status]));
  const rows = data.occ.filter((o) => sched.get(o.schedule_id)?.active && (o.due_date <= horizon) && (o.status !== "unpaid" ? o.due_date >= addDays(today, -30) : true));

  const state = (o: (typeof rows)[number]) => {
    if (o.status === "skipped") return "skipped";
    if (o.status === "paid" && !o.txn_id) return "paid";
    if (o.txn_id) return txStatus.get(o.txn_id) && txStatus.get(o.txn_id) !== "reversed" ? "paid" : "unpaid";
    return "unpaid";
  };
  void active; void effectiveState;
  const cats = data.cats;

  const section = (kind: "bill" | "income") => (
    <section className="space-y-3" aria-labelledby={`${kind}-h`}>
      <h2 id={`${kind}-h`} className="font-display text-2xl">{kind === "bill" ? "Bills & commitments" : "Income"}</h2>
      {l.schedules.filter((s) => s.kind === kind && s.active).length === 0 && <Empty title={kind === "bill" ? "No bills yet" : "No income scheduled"}>{kind === "bill" ? "Add rent, EMIs, subscriptions and utilities." : "Add your salary or other regular income."}</Empty>}
      <ul className="space-y-3">
        {l.schedules.filter((s) => s.kind === kind && s.active).map((s) => {
          const mine = rows.filter((o) => o.schedule_id === s.id);
          return (
            <li key={s.id} className="card" data-testid={`${kind}-card`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{s.name} <span className="text-sm text-muted">· {s.frequency}{s.amount_minor === null ? " · amount unknown" : ""}{s.is_estimate ? " · estimate" : ""}</span> {kind === "income" && !s.confirmed && <Badge tone="warn">uncertain</Badge>}</p>
                <p>{s.amount_minor === null ? <span className="text-muted">—</span> : <Money minor={s.amount_minor} currency={cur} />}</p>
              </div>
              <ul className="mt-3 divide-y divide-line/60">
                {mine.length === 0 && <li className="py-2 text-sm text-muted">No occurrences in the next 45 days.</li>}
                {mine.map((o) => {
                  const st = state(o);
                  return (
                    <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span>{fmt(o.due_date)} {st === "paid" ? <Badge tone="ok">{kind === "bill" ? "paid" : "received"}</Badge> : st === "skipped" ? <Badge>skipped</Badge> : o.due_date < today ? <Badge tone="danger">overdue</Badge> : <Badge tone="warn">upcoming</Badge>} <Money minor={o.amount_minor} currency={cur} className="ml-2" /></span>
                      <span className="flex flex-wrap items-center gap-2">
                        {st === "unpaid" && (
                          <details className="relative"><summary className="btn-primary cursor-pointer list-none">{kind === "bill" ? "Mark paid" : "Mark received"}</summary>
                            <div className="absolute right-0 z-10 mt-2 w-72 rounded-2xl border border-line bg-ink-800 p-4 shadow-xl">
                              <Form action={settleOccurrenceAction}><input type="hidden" name="id" value={o.id} />
                                <Field label="Account" name="accountId"><select id="accountId" name="accountId" defaultValue={s.account_id ?? accounts[0]?.id} className="input">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
                                <Field label="Date" name="date"><input id="date" name="date" type="date" defaultValue={today} className="input" /></Field>
                                <Field label="Actual amount" name="amount" hint={o.amount_minor === null ? "Required — no amount on file" : "Leave blank to use the scheduled amount"}><input id="amount" name="amount" inputMode="decimal" className="input" /></Field>
                                <Submit>Record</Submit></Form></div></details>
                        )}
                        {st === "unpaid" && kind === "bill" && <ActionButton action={skipOccurrenceAction} fields={{ id: o.id, skip: "1" }}>Skip</ActionButton>}
                        {st === "skipped" && <ActionButton action={skipOccurrenceAction} fields={{ id: o.id, skip: "0" }}>Unskip</ActionButton>}
                        {st === "paid" && o.txn_id && <ActionButton action={undoOccurrenceAction} fields={{ id: o.id }}>Undo</ActionButton>}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <details className="mt-3"><summary className="cursor-pointer text-sm text-lime">Edit</summary>
                <Form action={saveScheduleAction} className="mt-3 space-y-4"><input type="hidden" name="id" value={s.id} />
                  <ScheduleFields kind={kind} categories={cats} accounts={accounts} d={{ name: s.name, amount: s.amount_minor === null ? "" : toInputString(s.amount_minor, cur), frequency: s.frequency, anchor: s.anchor_date, end: s.end_date ?? "", categoryId: s.category_id ?? "", accountId: s.account_id ?? "", estimate: s.is_estimate, confirmed: s.confirmed }} />
                  <div className="flex gap-2"><Submit>Save changes</Submit></div></Form>
                <div className="mt-3"><ConfirmButton action={cancelScheduleAction} fields={{ id: s.id }} label={`Cancel ${kind}`} confirmLabel="Cancel it" title={`Cancel “${s.name}”?`} message="Future unpaid occurrences are removed. Past payments stay in your history." /></div>
              </details>
            </li>
          );
        })}
      </ul>
      <details className="card"><summary className="cursor-pointer font-medium text-lime">+ Add {kind === "bill" ? "a bill" : "income"}</summary>
        <Form action={saveScheduleAction} className="mt-4 space-y-4" resetOnSuccess>
          <ScheduleFields kind={kind} categories={cats} accounts={accounts} d={{ name: "", amount: "", frequency: "monthly", anchor: today, end: "", categoryId: "", accountId: "", estimate: false, confirmed: true }} />
          <Submit>{kind === "bill" ? "Add bill" : "Add income"}</Submit></Form></details>
    </section>
  );
  const orphaned = data.occ.filter((o) => sched.get(o.schedule_id) && !sched.get(o.schedule_id)!.active && o.status === "unpaid" && !o.txn_id);
  const cancelled = orphaned.length > 0 && (
    <section className="card border-warn/40" aria-labelledby="cx-h">
      <h2 id="cx-h" className="mb-2 font-medium text-warn">Overdue from cancelled bills</h2>
      <p className="mb-3 text-sm text-muted">These were unpaid when you cancelled the bill, so they still count against your allowance. Skip any you don’t owe.</p>
      <ul className="divide-y divide-line/60 text-sm">{orphaned.map((o) => (
        <li key={o.id} className="flex items-center justify-between gap-2 py-2"><span>{sched.get(o.schedule_id)!.name} · {fmt(o.due_date)} · <Money minor={o.amount_minor} currency={cur} /></span>
          <ActionButton action={skipOccurrenceAction} fields={{ id: o.id, skip: "1" }}>Skip</ActionButton></li>))}</ul>
    </section>
  );
  return (
    <div className="space-y-8">
      <PageHeader title="Bills & income" subtitle="A bill leaves your safe-to-spend until you mark it paid — a past due date alone never marks it paid." />
      {cancelled}
      {section("bill")}
      {section("income")}
    </div>
  );
}
