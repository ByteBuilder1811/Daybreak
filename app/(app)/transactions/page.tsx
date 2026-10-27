import Link from "next/link";
import { Plus } from "lucide-react";
import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { FilterPanel } from "@/components/filter-panel";
import { Badge, CategoryDot, Empty, Money, PageHeader } from "@/components/ui";

export const metadata = { title: "Transactions" };
export const dynamic = "force-dynamic";
const PAGE = 25;
const SORTS: Record<string, string> = {
  date_desc: "txn_date DESC, created_at DESC", date_asc: "txn_date ASC, created_at ASC",
  amount_desc: "amount_minor DESC", amount_asc: "amount_minor ASC",
};
const fmtDate = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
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
    if (/^[0-9a-f-]{36}$/i.test(category)) add("category_id = ?", category);
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) add("txn_date >= ?", from);
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) add("txn_date <= ?", to);
    const w = where.length ? "WHERE " + where.join(" AND ") : "";
    const total = (await c.tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM transactions ${w}`, p))[0]!.n;
    const rows = await c.tx.query<{ id: string; type: string; status: string; amount_minor: number; txn_date: string; description: string; merchant: string | null; category_id: string | null; account_id: string; source: string }>(
      `SELECT id,type,status,amount_minor,txn_date,description,merchant,category_id,account_id,source FROM transactions ${w} ORDER BY ${SORTS[sort]} LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, p);
    return { total, rows, cats: await getCategories(c), accounts: await c.tx.query<{ id: string; name: string }>("SELECT id,name FROM accounts ORDER BY created_at"), cur: c.profile.currency };
  });
  const catMap = new Map(data.cats.map((x) => [x.id, x]));
  const accMap = new Map(data.accounts.map((x) => [x.id, x.name]));
  const pages = Math.max(1, Math.ceil(data.total / PAGE));
  const groups: [string, typeof data.rows][] = [];
  for (const t of data.rows) { const g = groups[groups.length - 1]; if (g && g[0] === t.txn_date) g[1].push(t); else groups.push([t.txn_date, [t]]); }
  const qs = (over: Record<string, string>) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries({ q, type, status, account, category, from, to, sort, ...over })) if (v) u.set(k, v); return `?${u}`; };

  return (
    <div>
      <PageHeader title="Transactions" subtitle={`${data.total} transaction${data.total === 1 ? "" : "s"}`} actions={<Link href="/transactions/new" className="btn-primary"><Plus size={16} /> Add</Link>} />
      <FilterPanel activeCount={[type, status, account, category, from, to].filter(Boolean).length}
        search={<input name="q" defaultValue={q} placeholder="Search description, merchant, notes" aria-label="Search" className="input" />}>
        <select name="type" defaultValue={type} aria-label="Type" className="input"><option value="">All types</option>{["expense", "income", "refund", "transfer"].map((t) => <option key={t}>{t}</option>)}</select>
        <select name="status" defaultValue={status} aria-label="Status" className="input"><option value="">All statuses</option>{["posted", "pending", "reversed"].map((t) => <option key={t}>{t}</option>)}</select>
        <select name="account" defaultValue={account} aria-label="Account" className="input"><option value="">All accounts</option>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select name="category" defaultValue={category} aria-label="Category" className="input"><option value="">All categories</option>{data.cats.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <input name="from" type="date" defaultValue={from} aria-label="From date" className="input" />
        <input name="to" type="date" defaultValue={to} aria-label="To date" className="input" />
        <select name="sort" defaultValue={sort} aria-label="Sort" className="input"><option value="date_desc">Newest first</option><option value="date_asc">Oldest first</option><option value="amount_desc">Largest first</option><option value="amount_asc">Smallest first</option></select>
        <div className="flex gap-2"><button className="btn-primary">Apply</button><Link href="/transactions" className="btn-ghost">Reset</Link></div>
      </FilterPanel>
      {data.rows.length === 0 ? <Empty title={data.total === 0 && !q && !type && !status ? "No transactions yet" : "No matching transactions"}>Add one manually or <Link className="text-lime underline" href="/import">import a CSV</Link>.</Empty> : (
        <div className="space-y-5" data-testid="tx-list">
          {groups.map(([date, items]) => (
            <section key={date} aria-label={fmtDate(date)}>
              <h2 className="mb-2 flex items-center justify-between px-1 text-xs font-medium uppercase tracking-wider text-muted">
                <span>{fmtDate(date)}</span>
                <span className="tabular normal-case"><Money minor={items.reduce((s, t) => s + (t.status === "reversed" ? 0 : t.type === "expense" ? -t.amount_minor : t.type === "income" || t.type === "refund" ? t.amount_minor : 0), 0)} currency={data.cur} sign /></span>
              </h2>
              <ul className="card divide-y divide-line/60 overflow-hidden p-0">
                {items.map((t) => (
                  <li key={t.id}><Link href={`/transactions/${t.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition hover:bg-forest-900/50 active:bg-forest-900">
                    <span className="flex min-w-0 items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink-900"><CategoryDot color={t.category_id ? catMap.get(t.category_id)?.color : undefined} /></span>
                      <span className="min-w-0"><span className="block truncate font-medium">{t.merchant || t.description || t.type}</span>
                        <span className="block truncate text-xs text-muted">{accMap.get(t.account_id)} · {t.category_id ? catMap.get(t.category_id)?.name : t.type}</span></span></span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <Money minor={t.type === "expense" ? -t.amount_minor : t.amount_minor} currency={data.cur} sign={t.type !== "transfer"} tone={t.type !== "transfer"} className={t.status === "reversed" ? "line-through opacity-60" : ""} />
                      {(t.status !== "posted" || t.type === "transfer" || t.type === "refund" || t.source === "integration") && <span className="flex gap-1">{t.source === "integration" && <Badge tone="ok">auto</Badge>}{t.status !== "posted" && <Badge tone={t.status === "pending" ? "warn" : "muted"}>{t.status}</Badge>}{t.type === "transfer" && <Badge>transfer</Badge>}{t.type === "refund" && <Badge tone="ok">refund</Badge>}</span>}
                    </span>
                  </Link></li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pagination">
          {page > 1 ? <Link className="btn-ghost" href={qs({ page: String(page - 1) })}>Previous</Link> : <span />}
          <span className="text-muted">Page {page} of {pages}</span>
          {page < pages ? <Link className="btn-ghost" href={qs({ page: String(page + 1) })}>Next</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
