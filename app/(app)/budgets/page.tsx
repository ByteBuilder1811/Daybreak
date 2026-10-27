import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { loadFinance } from "@/server/data";
import { summarize } from "@/domain/finance/engine";
import { budgetPeriod, addDays } from "@/domain/finance/dates";
import { Badge, CategoryDot, Money, PageHeader, Progress } from "@/components/ui";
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
  const item = (b: (typeof d.budgets)[number]) => {
    const spent = b.category_id ? sum.byCategory.get(b.category_id) ?? 0 : sum.spending;
    const ratio = spent / b.limit_minor;
    const tone = ratio >= 1 ? "danger" : ratio * 100 >= b.warn_percent ? "warn" : "lime";
    const name = b.category_id ? catMap.get(b.category_id)?.name ?? "Category" : "Overall spending";
    return (
      <li key={b.id} className="card" data-testid="budget-row">
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="flex items-center gap-2 font-medium"><CategoryDot color={b.category_id ? catMap.get(b.category_id)?.color : "#c4f25a"} />{name}
          {tone === "danger" ? <Badge tone="danger">over budget</Badge> : tone === "warn" ? <Badge tone="warn">≥ {b.warn_percent}% used</Badge> : null}</p>
          <p className="text-sm"><Money minor={spent} currency={d.p.currency} /> of <Money minor={b.limit_minor} currency={d.p.currency} /></p></div>
        <div className="my-2"><Progress value={ratio} tone={tone} label={`${name} budget used`} /></div>
        <p className="text-xs text-muted">{spent <= b.limit_minor ? <><Money minor={b.limit_minor - spent} currency={d.p.currency} /> left</> : <><Money minor={spent - b.limit_minor} currency={d.p.currency} /> over</>}</p>
        <div className="mt-2"><ConfirmButton action={deleteBudgetAction} fields={{ id: b.id }} label="Remove" title="Remove this budget?" message="Your transactions are not affected." /></div>
      </li>
    );
  };
  return (
    <div className="space-y-6">
      <PageHeader title="Budgets" subtitle={`Current period ${period.start} → ${period.end}. Refunds reduce category spending; transfers are ignored.`} />
      {d.budgets.length === 0 && <p className="card text-sm text-muted">No budgets yet. Set an overall target or a limit per category below.</p>}
      <ul className="space-y-3">{overall && item(overall)}{d.budgets.filter((b) => b.category_id).map(item)}</ul>
      <section className="card" aria-labelledby="setb"><h2 id="setb" className="mb-3 font-medium">Set a budget</h2>
        <Form action={saveBudgetAction} resetOnSuccess className="grid gap-4 sm:grid-cols-4">
          <Field label="For" name="categoryId"><select id="categoryId" name="categoryId" className="input"><option value="">Overall spending</option>{d.cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Limit per period" name="limit"><input id="limit" name="limit" required inputMode="decimal" className="input" /></Field>
          <Field label="Warn at %" name="warnPercent"><input id="warnPercent" name="warnPercent" type="number" min={1} max={100} defaultValue={80} className="input" /></Field>
          <div className="self-end"><Submit>Save budget</Submit></div></Form></section>
      <section className="card"><h2 className="mb-3 font-medium">Add category</h2>
        <Form action={saveCategoryAction} resetOnSuccess className="flex flex-wrap items-end gap-3"><Field label="Name" name="name"><input id="name" name="name" required maxLength={60} className="input" /></Field><Submit>Add</Submit></Form></section>
      <section className="card"><h2 className="mb-3 font-medium">Previous periods</h2>
        <ul className="divide-y divide-line/60 text-sm">{history.map((h) => (<li key={h.start} className="flex justify-between py-2"><span>{h.start} → {h.end}</span><span><Money minor={h.spending} currency={d.p.currency} />{overall && <span className={h.spending > overall.limit_minor ? "ml-2 text-danger" : "ml-2 text-mint"}>{h.spending > overall.limit_minor ? "over target" : "within target"}</span>}</span></li>))}</ul></section>
    </div>
  );
}
