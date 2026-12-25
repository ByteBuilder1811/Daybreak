"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Check } from "lucide-react";
import { date } from "@/lib/format";
import { Submit } from "@/components/form";
import { importCommitAction, importPreviewAction, type ImportPreview, type ImportState } from "@/server/actions";
import { formatMoney } from "@/domain/finance/money";

const ERR: Record<string, string> = {
  INVALID_DATE: "not a valid date", INVALID_AMOUNT: "the amount isn’t a number", AMBIGUOUS_AMOUNT: "has both a debit and a credit",
  ZERO_AMOUNT: "the amount is zero", MISSING_FIELD: "the date or amount is missing",
};

function MappingFields({ p }: { p: ImportPreview }) {
  const opts = (sel: number | undefined, optional = false) => (
    <>
      {optional ? <option value="">None</option> : <option value="">Choose</option>}
      {p.header.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
    </>
  );
  const sel = (name: string, label: string, v: number | undefined, optional = false) => (
    <div><label className="label" htmlFor={name}>{label}</label><select id={name} name={name} className="input" defaultValue={v ?? ""}>{opts(v, optional)}</select></div>
  );
  return (
    <div className="grid gap-5 sm:grid-cols-3">
      {sel("mDate", "Date column", p.mapping.date)}{sel("mDesc", "Description column", p.mapping.description)}
      {sel("mAmount", "Amount column", p.mapping.amount, true)}{sel("mDebit", "Debit column", p.mapping.debit, true)}
      {sel("mCredit", "Credit column", p.mapping.credit, true)}{sel("mPid", "Reference number column", p.mapping.providerId, true)}
      <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" name="invertSign" defaultChecked={p.mapping.invertSign} className="size-5" /> Positive amounts are spending (most credit card statements)</label>
    </div>
  );
}

export function ImportWizard({ accounts, currency }: { accounts: { id: string; name: string }[]; currency: string }) {
  const [pv, pvAction] = useActionState<ImportState, FormData>(importPreviewAction, undefined);
  const [cm, cmAction] = useActionState<ImportState, FormData>(importCommitAction, undefined);
  const [remap, setRemap] = useState(false);
  const [extra, setExtra] = useState(0);
  const p = pv?.preview;
  const done = cm?.preview?.result;
  const rows = p?.analyzed;
  const m = p?.mapping;
  const counts = rows ? { valid: rows.filter((r) => r.status === "valid").length, err: rows.filter((r) => r.status === "error").length, dup: rows.filter((r) => r.status === "duplicate").length, poss: rows.filter((r) => r.status === "possible_duplicate").length } : null;

  const current = done ? 3 : rows && !remap ? 2 : p ? 1 : 0;
  const hidden = p && <><input type="hidden" name="csv" value={p.csv} /><input type="hidden" name="filename" value={p.filename} /><input type="hidden" name="accountId" value={p.accountId} /></>;

  if (done) return (
    <div className="card text-center" role="status" data-testid="import-result">
      <span className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-positive/14 text-positive"><Check size={24} aria-hidden /></span>
      <h2 className="text-xl font-semibold">{done.imported ? "Your statement is in" : "Nothing new to add"}</h2>
      <p className="mt-1 text-ink-2">{cm?.ok}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2"><Link href="/transactions" className="btn-primary">See transactions</Link><a href="/import" className="btn-ghost">Import another</a></div>
    </div>
  );

  return (
    <div>
      <ol className="mb-6 flex gap-5 text-[0.9375rem]" aria-label="Import steps">{["Choose file", "Match columns", "Check and import"].map((t, i) => <li key={t} aria-current={i === current ? "step" : undefined} className={i === current ? "font-semibold text-ink" : i < current ? "text-ink-2" : "text-muted"}>{t}</li>)}</ol>

      {!p && (
        <form action={pvAction} className="card space-y-5" encType="multipart/form-data">
          <div className="grid gap-5 sm:grid-cols-2">
            <div><label className="label" htmlFor="file">Statement file (CSV)</label><input id="file" name="file" type="file" accept=".csv,text/csv" required className="input" /></div>
            <div><label className="label" htmlFor="accountId">Account it’s from</label><select id="accountId" name="accountId" className="input">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
          </div>
          <p className="text-sm text-muted">Download it from your bank’s website under statements or account activity. Up to 2 MB or 5,000 rows, with dates written day first.</p>
          {pv?.error && <p role="alert" className="text-negative">{pv.error}</p>}
          <Submit>Read file</Submit>
        </form>
      )}

      {p && (!rows || remap) && (
        <form action={(fd) => { setRemap(false); pvAction(fd); }} className="card space-y-5">
          <div><h2 className="text-lg font-semibold">Which column is which?</h2><p className="text-[0.9375rem] text-ink-2">Use one amount column, or a debit and a credit column.</p></div>
          {hidden}<MappingFields p={p} />
          {p.rowsPreview && <div className="overflow-x-auto rounded-xl bg-sunken p-3"><table className="text-sm"><thead><tr>{p.header.map((h, i) => <th key={i} className="whitespace-nowrap px-3 py-1 text-left font-medium">{h}</th>)}</tr></thead><tbody>{p.rowsPreview.map((r, i) => <tr key={i} className="text-ink-2">{p.header.map((_, j) => <td key={j} className="whitespace-nowrap px-3 py-1">{r[j]}</td>)}</tr>)}</tbody></table></div>}
          {pv?.error && <p role="alert" className="text-negative">{pv.error}</p>}
          <Submit>Preview</Submit>
        </form>
      )}

      {p && rows && counts && !remap && (
        <form action={cmAction} className="space-y-5">
          {hidden}
          <input type="hidden" name="mDate" value={m!.date} /><input type="hidden" name="mDesc" value={m!.description} />
          {m!.amount !== undefined && <input type="hidden" name="mAmount" value={m!.amount} />}
          {m!.debit !== undefined && <><input type="hidden" name="mDebit" value={m!.debit} /><input type="hidden" name="mCredit" value={m!.credit} /></>}
          {m!.providerId !== undefined && <input type="hidden" name="mPid" value={m!.providerId} />}
          {m!.invertSign && <input type="hidden" name="invertSign" value="on" />}
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p data-testid="import-summary" className="text-ink-2"><strong className="font-semibold text-ink">{counts.valid} ready</strong>{counts.poss > 0 && `, ${counts.poss} possible ${counts.poss === 1 ? "duplicate" : "duplicates"}`}{counts.dup > 0 && `, ${counts.dup} already added`}{counts.err > 0 && `, ${counts.err} can’t be read`}</p>
            <button type="button" className="link" onClick={() => setRemap(true)}>Change columns</button>
          </div>
          <ul className="max-h-[28rem] divide-y divide-line overflow-auto rounded-2xl border border-line bg-surface" tabIndex={0} aria-label="Rows in this file">{rows.map((r) => {
            const no = r.status === "error" || r.status === "duplicate";
            return (
              <li key={r.line} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <span className={`min-w-0 flex-1 basis-48 ${no ? "text-muted" : ""}`}><span className="block truncate font-medium">{r.description || `Line ${r.line}`}</span>
                  <span className={`block text-sm ${r.status === "error" ? "text-negative" : "text-muted"}`}>{r.status === "error" ? `Line ${r.line}: ${ERR[r.errorCode!]}` : <>{date(r.date!)}{r.status === "duplicate" && ", already added"}</>}</span></span>
                {r.amount !== undefined && <span className={`tabular font-semibold ${no ? "text-muted" : r.type === "income" ? "text-positive" : ""}`}>{formatMoney(r.type === "expense" ? -r.amount : r.amount, currency, { sign: true, compact: true })}</span>}
                {r.status === "possible_duplicate" && <label className="flex w-full cursor-pointer items-center gap-2 text-sm text-caution"><input type="checkbox" name="include" value={r.line} className="size-5" onChange={(e) => setExtra((x) => x + (e.target.checked ? 1 : -1))} />Looks like one you already have. Add it anyway</label>}
              </li>
            );
          })}</ul>
          {cm?.error && <p role="alert" className="text-negative">{cm.error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {counts.valid + extra > 0 ? <Submit>{`Import ${counts.valid + extra} transaction${counts.valid + extra === 1 ? "" : "s"}`}</Submit> : <p className="text-ink-2">Everything here is already in Daybreak. Tick a row to add it anyway.</p>}
            <a href="/import" className="btn-quiet">Start over</a>
          </div>
        </form>
      )}
    </div>
  );
}
