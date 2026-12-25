import { DateInput } from "@/components/date-input";
import Link from "next/link";
import { Plus, ReceiptText } from "lucide-react";
import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { payee } from "@/lib/payee";
import { FilterPanel } from "@/components/filter-panel";
import { Badge, Empty, Money, PageHeader } from "@/components/ui";
import { CategoryIcon } from "@/components/category-icon";
import { date, day, relative, shortWeekday } from "@/lib/format";

export const metadata = { title: "Transactions" };
export const dynamic = "force-dynamic";
const PAGE = 25;
const SORTS: Record<string, string> = {
  date_desc: "txn_date DESC, created_at DESC", date_asc: "txn_date ASC, created_at ASC",
  amount_desc: "amount_minor DESC", amount_asc: "amount_minor ASC",
};
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function Transactions({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100), type = one(sp.type), status = one(sp.status), account = one(sp.account), category = one(sp.category);
  const from = one(sp.from), to = one(sp.to), sort = SORTS[one(sp.sort)] ? one(sp.sort) : "date_desc";
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const data = await withPage(async (c) => {
    const where: string[] = [], p: unknown[] = [];
    const add = (sql: string, v: unknown) => { p.push(v); where.push(sql.replaceAll("?", `$${p.length}`)); };
    if (q) add("(description ILIKE ? OR merchant ILIKE ? OR notes ILIKE ?)", `%${q.replace(/[%_\\]/g, "\\$&")}%`);
    if (["expense", "income", "refund", "transfer", "adjustment"].includes(type)) add("type = ?", type);
    if (["pending", "posted", "reversed"].includes(status)) add("status = ?", status);
    if (/^[0-9a-f-]{36}$/i.test(account)) add("(account_id = ? OR transfer_account_id = ?)", account);
    if (category === "none") where.push("category_id IS NULL AND type IN ('expense','refund')");
    else if (/^[0-9a-f-]{36}$/i.test(category)) add("category_id = ?", category);
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) add("txn_date >= ?", from);
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) add("txn_date <= ?", to);
    const w = where.length ? "WHERE " + where.join(" AND ") : "";
    const total = (await c.tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM transactions ${w}`, p))[0]!.n;
    const rows = await c.tx.query<{ id: string; type: string; status: string; amount_minor: number; txn_date: string; description: string; merchant: string | null; category_id: string | null; account_id: string; transfer_account_id: string | null; source: string }>(
      `SELECT id,type,status,amount_minor,txn_date,description,merchant,category_id,account_id,transfer_account_id,source FROM transactions ${w} ORDER BY ${SORTS[sort]} LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, p);
    return { total, rows, cats: await getCategories(c), accounts: await c.tx.query<{ id: string; name: string }>("SELECT id,name FROM accounts ORDER BY created_at"), cur: c.profile.currency, today: c.today };
  });
  const catMap = new Map(data.cats.map((x) => [x.id, x]));
  const accMap = new Map(data.accounts.map((x) => [x.id, x.name]));
  const pages = Math.max(1, Math.ceil(data.total / PAGE));
  const groups: [string, typeof data.rows][] = [];
  for (const t of data.rows) { const g = groups[groups.length - 1]; if (g && g[0] === t.txn_date) g[1].push(t); else groups.push([t.txn_date, [t]]); }
  const qs = (over: Record<string, string>) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries({ q, type, status, account, category, from, to, sort, ...over })) if (v) u.set(k, v); return `?${u}`; };

  const filtered = Boolean(q || type || status || account || category || from || to);
  const signed = (t: (typeof data.rows)[number]) => (t.status === "reversed" || t.type === "transfer" ? 0 : t.type === "expense" ? -t.amount_minor : t.amount_minor);

  return (
    <div className="mx-auto max-w-[52rem]">
      <PageHeader title="Transactions" subtitle={`${data.total.toLocaleString("en-IN")} ${filtered ? "found" : "in total"}`} actions={<><Link href="/import" className="btn-ghost">Import</Link><Link href="/transactions/new" className="btn-primary max-md:hidden"><Plus size={18} aria-hidden /> Add</Link></>} />
      <FilterPanel query={q} activeCount={[type, status, account, category, from, to].filter(Boolean).length}>
        <select name="type" defaultValue={type} aria-label="Type" className="input"><option value="">All types</option>{[["expense", "Expenses"], ["income", "Income"], ["refund", "Refunds"], ["transfer", "Transfers"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select name="category" defaultValue={category} aria-label="Category" className="input"><option value="">All categories</option><option value="none">No category</option>{data.cats.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select name="account" defaultValue={account} aria-label="Account" className="input"><option value="">All accounts</option>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select name="status" defaultValue={status} aria-label="Status" className="input"><option value="">Any status</option><option value="posted">Completed</option><option value="pending">Pending</option><option value="reversed">Cancelled</option></select>
        <div className="text-sm text-ink-2">From<DateInput aria-label="From date" name="from" defaultValue={from} /></div>
        <div className="text-sm text-ink-2">To<DateInput aria-label="To date" name="to" defaultValue={to} /></div>
        <label className="text-sm text-ink-2">Order<select name="sort" defaultValue={sort} className="input mt-1"><option value="date_desc">Newest first</option><option value="date_asc">Oldest first</option><option value="amount_desc">Largest first</option><option value="amount_asc">Smallest first</option></select></label>
        <div className="flex items-end gap-2"><button className="btn-primary flex-1">Apply</button><Link href="/transactions" className="btn-quiet">Clear</Link></div>
      </FilterPanel>
      {data.rows.length === 0 ? (filtered
        ? <Empty title="No matching transactions" action={<Link className="btn-ghost" href="/transactions">Clear search and filters</Link>}>Try a different name, or a wider date range.</Empty>
        : <Empty icon={ReceiptText} title="No transactions yet" action={<div className="flex flex-wrap justify-center gap-2"><Link className="btn-primary" href="/transactions/new">Add one</Link><Link className="btn-ghost" href="/import">Import a statement</Link></div>}>Add what you spend as you go, or bring in a statement from your bank.</Empty>
      ) : (
        <div className="space-y-6" data-testid="tx-list">
          {groups.map(([d, items]) => (
            <section key={d} aria-label={date(d)}>
              <h2 className="mb-2 flex items-baseline justify-between gap-3 px-1 text-[0.9375rem]">
                <span className="font-semibold">{relative(d, data.today) === day(d) ? shortWeekday(d) : `${relative(d, data.today)}, ${day(d)}`}</span>
                {items.length > 1 && <Money minor={items.reduce((s, t) => s + signed(t), 0)} currency={data.cur} sign className="text-muted" />}
              </h2>
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                {items.map((t) => {
                  const c = t.category_id ? catMap.get(t.category_id) : undefined;
                  const off = t.status === "reversed";
                  return (
                    <li key={t.id}><Link href={`/transactions/${t.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-raised/60 active:bg-raised">
                      <CategoryIcon name={c?.name} color={c?.color} type={t.type} />
                      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{payee(t.merchant) || t.description || c?.name || (t.type === "transfer" ? "Transfer" : t.type === "income" ? "Income" : "Expense")}</span>
                        <span className="block truncate text-sm text-muted">{t.type === "transfer" ? `${accMap.get(t.account_id)} to ${accMap.get(t.transfer_account_id ?? "") ?? "another account"}` : <>{c?.name ?? "No category"}{data.accounts.length > 1 && `, ${accMap.get(t.account_id)}`}</>}</span></span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <Money minor={t.type === "expense" ? -t.amount_minor : t.amount_minor} currency={data.cur} sign={t.type !== "transfer"} tone={!off && t.type !== "transfer"} className={`font-semibold ${off ? "text-muted line-through" : ""}`} />
                        {(t.status !== "posted" || t.type === "refund") && <span className="flex gap-1">{t.status !== "posted" && <Badge tone={t.status === "pending" ? "warn" : "muted"}>{off ? "Cancelled" : "Pending"}</Badge>}{t.type === "refund" && <Badge tone="ok">Refund</Badge>}</span>}
                      </span>
                    </Link></li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      {pages > 1 && (
        <nav className="mt-8 flex items-center justify-between gap-3" aria-label="Pages">
          {page > 1 ? <Link className="btn-ghost" href={qs({ page: String(page - 1) })}>Newer</Link> : <span />}
          <span className="tabular text-sm text-muted">Page {page} of {pages}</span>
          {page < pages ? <Link className="btn-ghost" href={qs({ page: String(page + 1) })}>Older</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
