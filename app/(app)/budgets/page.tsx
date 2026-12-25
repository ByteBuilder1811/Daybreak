import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { loadFinance } from "@/server/data";
import { summarize } from "@/domain/finance/engine";
import { budgetPeriod, addDays, daysInclusive } from "@/domain/finance/dates";
import { toInputString } from "@/domain/finance/money";
import { Plus, Target } from "lucide-react";
import { Sheet } from "@/components/sheet";
import { MoneyInput } from "@/components/currency";
import { CategoryIcon } from "@/components/category-icon";
import { day } from "@/lib/format";
import { Badge, Empty, Money, PageHeader, Progress, SectionTitle } from "@/components/ui";
import { ConfirmButton, Field, Form, Submit } from "@/components/form";
import { deleteBudgetAction, saveBudgetAction, saveCategoryAction } from "@/server/actions";

export const metadata = { title: "Budgets" };
export const dynamic = "force-dynamic";

export default async function Budgets() {
  const d = await withPage(async (c) => {
    const l = await loadFinance(c.tx, c.uid, c.profile, c.today);
    return { l, cats: await getCategories(c), budgets: await c.tx.query<{ id: string; category_id: string | null; limit_minor: number; warn_percent: number }>("SELECT * FROM category_budgets"), p: c.profile, today: c.today };
  });
  const period = budgetPeriod(d.today, d.p.budget_start_day);
  const sum = summarize(d.l.input.transactions, period.start, period.end);
  // last 3 completed periods for history
  const history: { start: string; end: string; spending: number }[] = [];
  let cursor = period.start;
  for (let i = 0; i < 3; i++) { const prev = budgetPeriod(addDays(cursor, -1), d.p.budget_start_day); history.push({ ...prev, spending: summarize(d.l.input.transactions, prev.start, prev.end).spending }); cursor = prev.start; }
  const catMap = new Map(d.cats.map((c) => [c.id, c]));
  const overall = d.budgets.find((b) => b.category_id === null);
  const cur = d.p.currency;
  const left = daysInclusive(d.today, period.end);
  const rest = d.budgets.filter((b) => b.category_id);
  const spentOf = (b: (typeof d.budgets)[number]) => (b.category_id ? sum.byCategory.get(b.category_id) ?? 0 : sum.spending);
  const nameOf = (b: (typeof d.budgets)[number]) => (b.category_id ? catMap.get(b.category_id)?.name ?? "Category" : "Everything");
  const toneOf = (b: (typeof d.budgets)[number]) => { const r = spentOf(b) / b.limit_minor; return r > 1 ? "danger" as const : r * 100 >= b.warn_percent ? "warn" as const : "accent" as const; };
  const status = (b: (typeof d.budgets)[number]) => { const over = spentOf(b) - b.limit_minor; return over > 0 ? <span className="font-medium text-negative"><Money minor={over} currency={cur} /> over</span> : <><Money minor={-over} currency={cur} /> left</>; };

  const form = (b?: (typeof d.budgets)[number]) => (
    <Form action={saveBudgetAction}>
      {b ? <input type="hidden" name="categoryId" value={b.category_id ?? ""} /> : <Field label="Budget for" name="categoryId"><select name="categoryId" className="input"><option value="">Everything</option>{d.cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
      <Field label="Limit each period" name="limit"><MoneyInput big name="limit" required defaultValue={b ? toInputString(b.limit_minor, cur) : ""} /></Field>
      <Field label="Warn me at" name="warnPercent" hint="Percent of the limit"><input name="warnPercent" type="number" inputMode="numeric" min={1} max={100} defaultValue={b?.warn_percent ?? 80} className="input" /></Field>
      <Submit className="w-full">Save budget</Submit>
    </Form>
  );
  const edit = (b: (typeof d.budgets)[number]) => (
    <Sheet trigger="Edit" triggerClass="btn-quiet -mr-2" triggerLabel={`Edit ${nameOf(b)} budget`} title={`${nameOf(b)} budget`}>
      {form(b)}
      <div className="mt-4 flex justify-center"><ConfirmButton variant="quiet" action={deleteBudgetAction} fields={{ id: b.id }} label="Remove budget" confirmLabel="Remove" title="Remove this budget?" message="Your transactions aren’t affected." /></div>
    </Sheet>
  );

  return (
    <div className="mx-auto max-w-[52rem]">
      <PageHeader title="Budgets" subtitle={`${day(period.start)} to ${day(period.end)}, ${left} ${left === 1 ? "day" : "days"} left`} actions={<><Sheet trigger="New category" triggerClass="btn-ghost" title="New category"><Form action={saveCategoryAction}><Field label="Name" name="name"><input name="name" required maxLength={60} placeholder="Pets" className="input" /></Field><Submit className="w-full">Add category</Submit></Form></Sheet>
        <Sheet trigger={<><Plus size={18} aria-hidden />Set a budget</>} triggerClass="btn-primary" title="Set a budget">{form()}</Sheet></>} />
      {d.budgets.length === 0 && <Empty icon={Target} title="No budgets yet">Set one limit for everything, or for the categories that tend to run away from you.</Empty>}
      {overall && (
        <section className="card mb-6" data-testid="budget-row" aria-label="Overall budget">
          <div className="flex items-start justify-between gap-3"><div><p className="text-ink-2">Spent on everything</p><p className="mt-1 text-4xl font-semibold leading-none tracking-[-0.02em]"><Money minor={spentOf(overall)} currency={cur} /></p></div>{edit(overall)}</div>
          <div className="mt-5"><Progress value={spentOf(overall) / overall.limit_minor} tone={toneOf(overall)} label="Overall budget used" /></div>
          <div className="mt-2 flex justify-between gap-3 text-[0.9375rem] text-ink-2"><span>{status(overall)}</span><span>of <Money minor={overall.limit_minor} currency={cur} /></span></div>
        </section>
      )}
      {rest.length > 0 && (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">{rest.map((b) => {
          const c = catMap.get(b.category_id!);
          return (
            <li key={b.id} className="flex items-center gap-3 px-4 py-4" data-testid="budget-row">
              <CategoryIcon name={c?.name} color={c?.color} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3"><span className="truncate font-medium">{nameOf(b)}</span><span className="shrink-0 text-[0.9375rem] text-ink-2">{status(b)}</span></div>
                <div className="my-2"><Progress value={spentOf(b) / b.limit_minor} tone={toneOf(b)} label={`${nameOf(b)} budget used`} /></div>
                <p className="text-sm text-muted"><Money minor={spentOf(b)} currency={cur} /> of <Money minor={b.limit_minor} currency={cur} /></p>
              </div>
              {edit(b)}
            </li>
          );
        })}</ul>
      )}
      {history.some((h) => h.spending > 0) && (
        <section className="mt-8" aria-labelledby="hist"><SectionTitle id="hist">Earlier periods</SectionTitle>
          <ul className="card divide-y divide-line py-1">{history.map((h) => (
            <li key={h.start} className="flex items-baseline justify-between gap-3 py-3"><span className="text-ink-2">{day(h.start)} to {day(h.end)}</span><span className="flex items-baseline gap-2"><Money minor={h.spending} currency={cur} className="font-medium" />{overall && h.spending > overall.limit_minor && <Badge tone="danger">Over</Badge>}</span></li>))}</ul></section>
      )}
    </div>
  );
}
