import { DateInput } from "@/components/date-input";
import { CalendarClock, Plus } from "lucide-react";
import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { loadFinance } from "@/server/data";
import { Badge, Empty, Money, PageHeader, SectionTitle } from "@/components/ui";
import { ActionButton, ConfirmButton, Field, Form, Submit } from "@/components/form";
import { Sheet } from "@/components/sheet";
import { MoneyInput } from "@/components/currency";
import { SkipButton } from "@/features/schedules/SkipButton";
import { CategoryIcon } from "@/components/category-icon";
import { cancelScheduleAction, saveScheduleAction, settleOccurrenceAction, skipOccurrenceAction, undoOccurrenceAction } from "@/server/actions";
import { FREQUENCY, ScheduleFields } from "@/features/schedules/ScheduleFields";
import { toInputString } from "@/domain/finance/money";
import { addDays, budgetPeriod } from "@/domain/finance/dates";
import { day, relative } from "@/lib/format";

export const metadata = { title: "Bills & income" };
export const dynamic = "force-dynamic";

export default async function Bills() {
  const data = await withPage(async (c) => {
    const l = await loadFinance(c.tx, c.uid, c.profile, c.today);
    const occ = await c.tx.query<{ id: string; schedule_id: string; due_date: string; amount_minor: number | null; status: string; txn_id: string | null }>(
      "SELECT id, schedule_id, due_date, amount_minor, status, txn_id FROM schedule_occurrences ORDER BY due_date");
    return { l, occ, cats: await getCategories(c), cur: c.profile.currency, today: c.today, startDay: c.profile.budget_start_day };
  });
  const { l, today, cur, cats } = data;
  const accounts = l.input.accounts.filter((a) => !a.archived);
  const sched = new Map(l.schedules.map((s) => [s.id, s]));
  const catMap = new Map(cats.map((c) => [c.id, c]));
  const txStatus = new Map(l.input.transactions.map((t) => [t.id, t.status]));
  const state = (o: (typeof data.occ)[number]) => {
    if (o.status === "skipped") return "skipped";
    if (o.status === "paid" && !o.txn_id) return "paid";
    if (o.txn_id) return txStatus.get(o.txn_id) && txStatus.get(o.txn_id) !== "reversed" ? "paid" : "unpaid";
    return "unpaid";
  };
  const rows = data.occ.filter((o) => sched.has(o.schedule_id)).map((o) => ({ ...o, s: sched.get(o.schedule_id)!, state: state(o) }));
  // overdue items of a cancelled bill are still owed, so they stay in the list until paid or skipped
  const open = rows.filter((o) => o.state === "unpaid" && o.due_date <= addDays(today, 45));
  const done = rows.filter((o) => o.state !== "unpaid" && o.due_date >= addDays(today, -35)).reverse();
  const period = budgetPeriod(today, data.startDay);
  const owed = open.filter((o) => o.s.kind === "bill" && o.due_date <= period.end).reduce((a, o) => a + (o.amount_minor ?? 0), 0);

  const blank = (name = "") => ({ name, amount: "", frequency: "monthly", anchor: today, end: "", categoryId: "", accountId: "", estimate: false, confirmed: true });
  const add = (kind: "bill" | "income", triggerClass: string) => (
    <Sheet trigger={<><Plus size={18} aria-hidden />{kind === "bill" ? "Add bill" : "Add income"}</>} triggerClass={triggerClass} title={kind === "bill" ? "Add a bill" : "Add income"} description={kind === "bill" ? "It’s held back from your allowance until you mark it paid." : undefined}>
      <Form action={saveScheduleAction}><ScheduleFields kind={kind} categories={cats} accounts={accounts} d={blank()} /><Submit className="w-full">{kind === "bill" ? "Save bill" : "Save income"}</Submit></Form>
    </Sheet>
  );

  const list = (kind: "bill" | "income") => {
    const mine = l.schedules.filter((s) => s.kind === kind && s.active);
    if (!mine.length) return null;
    return (
      <section aria-labelledby={`${kind}-h`}>
        <SectionTitle id={`${kind}-h`}>{kind === "bill" ? "Regular bills" : "Income"}</SectionTitle>
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">{mine.map((s) => {
          const c = s.category_id ? catMap.get(s.category_id) : undefined;
          return (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3" data-testid={`${kind}-card`}>
              <CategoryIcon name={c?.name ?? s.name} color={c?.color} type={kind === "income" ? "income" : undefined} />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.name}</span>
                <span className="text-sm text-muted">{FREQUENCY[s.frequency]}{s.is_estimate && ", amount varies"}{kind === "income" && !s.confirmed && ", not certain"}</span></span>
              {s.amount_minor === null ? <span className="text-sm text-caution">No amount</span> : <Money minor={s.amount_minor} currency={cur} className="font-semibold" />}
              <Sheet trigger="Edit" triggerClass="btn-quiet -mr-2" triggerLabel={`Edit ${s.name}`} title={`Edit ${s.name}`}>
                <Form action={saveScheduleAction}><input type="hidden" name="id" value={s.id} />
                  <ScheduleFields kind={kind} categories={cats} accounts={accounts} d={{ name: s.name, amount: s.amount_minor === null ? "" : toInputString(s.amount_minor, cur), frequency: s.frequency, anchor: s.anchor_date, end: s.end_date ?? "", categoryId: s.category_id ?? "", accountId: s.account_id ?? "", estimate: s.is_estimate, confirmed: s.confirmed }} />
                  <Submit className="w-full">Save changes</Submit></Form>
                <div className="mt-4 flex justify-center"><ConfirmButton variant="quiet" action={cancelScheduleAction} fields={{ id: s.id }} label={kind === "bill" ? "Stop this bill" : "Stop this income"} confirmLabel="Stop it" title={`Stop ${s.name}?`} message="Future dates are removed. Anything already overdue stays until you pay or skip it, and past payments stay in your history." /></div>
              </Sheet>
            </li>
          );
        })}</ul>
      </section>
    );
  };

  const dueRow = (o: (typeof open)[number]) => {
    const bill = o.s.kind === "bill", late = o.due_date < today;
    const rel = relative(o.due_date, today);
    const amount = o.amount_minor === null ? <span className="text-sm text-caution">No amount</span> : <Money minor={bill ? -o.amount_minor : o.amount_minor} sign tone currency={cur} className="font-semibold sm:text-lg" />;
    return (
      <li key={o.id} className="flex items-center gap-4 px-4 py-3.5">
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{o.s.name}</span>
          <span className="block sm:hidden">{amount}</span>
          <span className={`block text-sm ${late && bill ? "font-medium text-negative" : "text-muted"}`}>{late ? `${bill ? "Overdue" : "Expected"}, ${day(o.due_date)}` : rel === day(o.due_date) ? rel : `${rel}, ${day(o.due_date)}`}{!o.s.active && ", bill stopped"}</span></span>
        <span className="max-sm:hidden">{amount}</span>
        <Sheet trigger={bill ? "Mark paid" : "Mark received"} triggerClass="btn-ghost shrink-0 sm:min-w-36" title={bill ? `Pay ${o.s.name}` : `Receive ${o.s.name}`} description="This adds the transaction for you.">
          <Form action={settleOccurrenceAction}><input type="hidden" name="id" value={o.id} />
            <Field label="Amount" name="amount" hint={o.amount_minor === null ? "Enter what you actually paid." : undefined}><MoneyInput big name="amount" required={o.amount_minor === null} defaultValue={o.amount_minor === null ? "" : toInputString(o.amount_minor, cur)} /></Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label={bill ? "Paid from" : "Paid into"} name="accountId"><select name="accountId" defaultValue={o.s.account_id ?? accounts[0]?.id} className="input">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
              <Field label="Date" name="date"><DateInput name="date" max={today} defaultValue={today} /></Field>
            </div>
            <Submit className="w-full">{bill ? "Record payment" : "Record income"}</Submit></Form>
          {bill && <div className="mt-3 flex justify-center"><SkipButton action={skipOccurrenceAction} id={o.id} /></div>}
        </Sheet>
      </li>
    );
  };

  return (
    <div>
      <PageHeader title="Bills & income" subtitle={owed > 0 ? <>You have <strong className="font-semibold text-ink"><Money minor={owed} currency={cur} /></strong> left to pay by {day(period.end)}</> : "Bills are held back from your daily allowance until you mark them paid"} actions={<>{add("income", "btn-ghost")}{add("bill", "btn-primary")}</>} />
      {l.schedules.filter((s) => s.active).length === 0 && open.length === 0 ? (
        <Empty icon={CalendarClock} title="No bills or income yet">Add your rent, EMIs, subscriptions and salary. We’ll hold the bills back so you never spend money that’s already spoken for.</Empty>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="space-y-8">
            {open.length === 0 && <section aria-labelledby="due-h"><SectionTitle id="due-h">Due next</SectionTitle><p className="card text-ink-2">Nothing due in the next 45 days</p></section>}
            {([["due-h", `By ${day(period.end)}`, open.filter((o) => o.due_date <= period.end)], ["later-h", "Later", open.filter((o) => o.due_date > period.end)]] as const).map(([id, title, items]) => items.length > 0 && (
              <section key={id} aria-labelledby={id}>
                <SectionTitle id={id}>{title}</SectionTitle>
                <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">{items.map((o) => dueRow(o))}</ul>
              </section>
            ))}
            {done.length > 0 && (
              <section aria-labelledby="done-h">
                <SectionTitle id="done-h">Done</SectionTitle>
                <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">{done.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="min-w-0 flex-1"><span className="block truncate">{o.s.name}</span><span className="text-sm text-muted">{day(o.due_date)}</span></span>
                    <Money minor={o.amount_minor} currency={cur} className="text-ink-2" />
                    <Badge tone={o.state === "paid" ? "ok" : "muted"}>{o.state === "skipped" ? "Skipped" : o.s.kind === "bill" ? "Paid" : "Received"}</Badge>
                    {o.state === "skipped" ? <ActionButton variant="quiet" action={skipOccurrenceAction} fields={{ id: o.id, skip: "0" }}>Undo</ActionButton> : o.txn_id && <ActionButton variant="quiet" action={undoOccurrenceAction} fields={{ id: o.id }}>Undo</ActionButton>}
                  </li>))}</ul>
              </section>
            )}
          </div>
          <div className="space-y-8">{list("bill")}{list("income")}</div>
        </div>
      )}
    </div>
  );
}
