"use client";
import { useActionState } from "react";
import { Submit } from "@/components/form";
import { importCommitAction, importPreviewAction, type ImportPreview, type ImportState } from "@/server/actions";
import { formatMoney } from "@/domain/finance/money";

const LABEL: Record<string, string> = {
  valid: "Ready", error: "Error", duplicate: "Duplicate (skipped)", possible_duplicate: "Possible duplicate",
};
const ERR: Record<string, string> = {
  INVALID_DATE: "Not a valid date (dates are read day-first, DD/MM/YYYY)", INVALID_AMOUNT: "Amount is not valid", AMBIGUOUS_AMOUNT: "Both debit and credit have values",
  ZERO_AMOUNT: "Amount is zero", MISSING_FIELD: "A required value is missing",
};

function MappingFields({ p }: { p: ImportPreview }) {
  const opts = (sel: number | undefined, optional = false) => (
    <>
      {optional ? <option value="">— none —</option> : <option value="">Choose…</option>}
      {p.header.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
    </>
  );
  const sel = (name: string, label: string, v: number | undefined, optional = false) => (
    <div><label className="label" htmlFor={name}>{label}</label><select id={name} name={name} className="input" defaultValue={v ?? ""}>{opts(v, optional)}</select></div>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {sel("mDate", "Date column", p.mapping.date)}{sel("mDesc", "Description column", p.mapping.description)}
      {sel("mAmount", "Single amount column", p.mapping.amount, true)}{sel("mDebit", "Debit column", p.mapping.debit, true)}
      {sel("mCredit", "Credit column", p.mapping.credit, true)}{sel("mPid", "Bank reference / ID column", p.mapping.providerId, true)}
      <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" name="invertSign" defaultChecked={p.mapping.invertSign} className="accent-lime" /> Positive amounts are spending (credit-card statements)</label>
    </div>
  );
}

export function ImportWizard({ accounts, currency }: { accounts: { id: string; name: string }[]; currency: string }) {
  const [pv, pvAction] = useActionState<ImportState, FormData>(importPreviewAction, undefined);
  const [cm, cmAction] = useActionState<ImportState, FormData>(importCommitAction, undefined);
  const p = pv?.preview;
  const done = cm?.preview?.result;
  const rows = p?.analyzed;
  const m = p?.mapping;
  const counts = rows ? { valid: rows.filter((r) => r.status === "valid").length, err: rows.filter((r) => r.status === "error").length, dup: rows.filter((r) => r.status === "duplicate").length, poss: rows.filter((r) => r.status === "possible_duplicate").length } : null;

  return (
    <div className="space-y-6">
      <form action={pvAction} className="card space-y-4" encType="multipart/form-data">
        <h2 className="font-medium">1. Choose a file</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="file">CSV file</label><input id="file" name="file" type="file" accept=".csv,text/csv" required className="input py-2" /></div>
          <div><label className="label" htmlFor="accountId">Account</label><select id="accountId" name="accountId" className="input" defaultValue={p?.accountId}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
        </div>
        <p className="text-xs text-muted">Processed on this server only. Max 2 MB / 5,000 rows. Dates are read day-first. We never ask for bank passwords.</p>
        {pv?.error && <p role="alert" className="text-sm text-danger">{pv.error}</p>}
        <Submit>Read file</Submit>
      </form>

      {p && !rows && (
        <form action={pvAction} className="card space-y-4">
          <h2 className="font-medium">2. Confirm columns</h2>
          <input type="hidden" name="csv" value={p.csv} /><input type="hidden" name="filename" value={p.filename} /><input type="hidden" name="accountId" value={p.accountId} />
          <MappingFields p={p} />
          <Submit>Preview import</Submit>
        </form>
      )}

      {p && rows && counts && !done && (
        <form action={cmAction} className="card space-y-4">
          <h2 className="font-medium">{`3. Review and import`}</h2>
          <input type="hidden" name="csv" value={p.csv} /><input type="hidden" name="filename" value={p.filename} /><input type="hidden" name="accountId" value={p.accountId} />
          <input type="hidden" name="mDate" value={m!.date} /><input type="hidden" name="mDesc" value={m!.description} />
          {m!.amount !== undefined && <input type="hidden" name="mAmount" value={m!.amount} />}
          {m!.debit !== undefined && <><input type="hidden" name="mDebit" value={m!.debit} /><input type="hidden" name="mCredit" value={m!.credit} /></>}
          {m!.providerId !== undefined && <input type="hidden" name="mPid" value={m!.providerId} />}
          {m!.invertSign && <input type="hidden" name="invertSign" value="on" />}
          <p className="text-sm" data-testid="import-summary">{counts.valid} ready · {counts.poss} possible duplicates · {counts.dup} duplicates · {counts.err} with errors. Rows with errors are skipped; the rest import together or not at all.</p>
          <div className="max-h-96 overflow-auto rounded-xl border border-line">
            <table className="w-full text-left text-sm"><thead className="sticky top-0 bg-ink-900 text-xs uppercase text-muted"><tr><th className="p-2">Line</th><th className="p-2">Date</th><th className="p-2">Description</th><th className="p-2 text-right">Amount</th><th className="p-2">Status</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.line} className="border-t border-line/60">
                  <td className="p-2 text-muted">{r.line}</td><td className="p-2">{r.date ?? "—"}</td><td className="p-2">{r.description}</td>
                  <td className="p-2 text-right tabular">{r.amount !== undefined ? formatMoney(r.type === "expense" ? -r.amount : r.amount, currency) : "—"}</td>
                  <td className="p-2">{r.status === "possible_duplicate" ? <label className="flex items-center gap-2 text-warn"><input type="checkbox" name="include" value={r.line} className="accent-lime" /> {LABEL[r.status]} — import anyway</label>
                    : <span className={r.status === "valid" ? "text-mint" : r.status === "error" ? "text-danger" : "text-muted"}>{LABEL[r.status]}{r.errorCode ? ` — ${ERR[r.errorCode]}` : ""}</span>}</td>
                </tr>))}</tbody></table>
          </div>
          {cm?.error && <p role="alert" className="text-sm text-danger">{cm.error}</p>}
          <Submit>{`Import ${counts.valid} transaction${counts.valid === 1 ? "" : "s"}`}</Submit>
        </form>
      )}

      {done && (
        <div className="card border-mint/40" role="status" data-testid="import-result">
          <h2 className="font-medium text-mint">Import complete</h2>
          <p className="mt-1 text-sm">{cm?.ok}</p>
        </div>
      )}
    </div>
  );
}
