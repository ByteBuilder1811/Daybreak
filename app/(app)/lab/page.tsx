import Link from "next/link";
import { z } from "zod";
import { withPage } from "@/server/page";
import { checkInvariants, SCENARIOS } from "@/server/lab/sim";
import { requeueAction, resetLabAction } from "@/server/lab/actions";
import { requireUser } from "@/server/auth";
import { Badge, Empty, Money, PageHeader } from "@/components/ui";
import { ActionButton, ConfirmButton } from "@/components/form";
import { LabControls } from "@/features/lab/LabControls";

export const metadata = { title: "Payment reliability lab" };
export const dynamic = "force-dynamic";

const tone = (s: string) => (s === "succeeded" || s === "processed" ? "ok" : s === "dead" || s === "failed" ? "danger" : s === "queued" || s === "pending" ? "warn" : "muted");

export default async function Lab({ searchParams }: { searchParams: Promise<{ payment?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const selected = z.uuid().safeParse(sp.payment).success ? sp.payment! : null;
  const invariants = await checkInvariants(user.id);
  const d = await withPage(async (c) => ({
    payments: await c.tx.query<{ id: string; label: string | null; status: string; amount_minor: number; net: number; attempt: number }>(
      `SELECT p.id,p.label,p.status,p.amount_minor,p.attempt, COALESCE((SELECT sum(amount_minor) FROM lab_ledger l WHERE l.payment_id=p.id),0)::bigint AS net
         FROM lab_payments p ORDER BY p.created_at DESC LIMIT 30`),
    events: selected ? await c.tx.query<{ id: string; provider_event_id: string; type: string; status: string; tries: number; delivery_count: number; outcome: string | null }>("SELECT id,provider_event_id,type,status,tries,delivery_count,outcome FROM lab_events WHERE payment_id=$1 ORDER BY received_at", [selected]) : [],
    ledger: selected ? await c.tx.query<{ id: number; kind: string; amount_minor: number; refund_id: string | null }>("SELECT id,kind,amount_minor,refund_id FROM lab_ledger WHERE payment_id=$1 ORDER BY id", [selected]) : [],
    log: selected ? await c.tx.query<{ id: number; level: string; message: string; from_status: string | null; to_status: string | null }>("SELECT id,level,message,from_status,to_status FROM lab_log WHERE payment_id=$1 ORDER BY id", [selected]) : [],
    dead: await c.tx.query<{ id: string; payment_id: string; type: string; outcome: string | null }>("SELECT id,payment_id,type,outcome FROM lab_events WHERE status='dead' ORDER BY received_at DESC LIMIT 10"),
  }));
  const scenarios = Object.entries(SCENARIOS).map(([name, s]) => ({ name, title: s.title, description: s.description }));

  return (
    <div className="space-y-6">
      <PageHeader title="Payment reliability lab" subtitle="Break a simulated ₹1,000 payment and check that money is never counted twice."
        actions={d.payments.length > 0 ? <ConfirmButton action={resetLabAction} fields={{}} label="Reset lab" confirmLabel="Reset" title="Delete all simulated payments?" message="This removes lab data only. Your real accounts and transactions are not touched." /> : undefined} />
      <p className="rounded-2xl border border-warn/40 bg-warn/10 p-3 text-sm text-warn">Synthetic data only. No real money, bank or payment provider is involved, and nothing here affects your balances.</p>

      {!process.env.DATABASE_URL && <p className="text-xs text-muted">This instance uses the embedded database, which runs one transaction at a time. True parallel behaviour is verified by the PostgreSQL test suite, or by setting DATABASE_URL.</p>}

      <LabControls scenarios={scenarios} />

      <section className="card" aria-labelledby="inv"><h2 id="inv" className="mb-2 font-medium">Invariants across all simulated payments</h2>
        <ul className="space-y-1 text-sm" data-testid="invariants">{invariants.map((i) => <li key={i.label} className={i.pass ? "text-mint" : "text-danger"}>{i.pass ? "✓" : "✗"} {i.label}</li>)}</ul></section>

      {d.dead.length > 0 && (
        <section className="card border-danger/30" aria-labelledby="dlq"><h2 id="dlq" className="mb-2 font-medium">Dead letter queue</h2>
          <ul className="divide-y divide-line/60 text-sm">{d.dead.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2"><Link href={`/lab?payment=${e.payment_id}#inspect`} className="min-w-0"><span className="block">{e.type}</span><span className="block truncate text-xs text-muted">{e.outcome}</span></Link>
              <ActionButton action={requeueAction} fields={{ id: e.id }}>Requeue</ActionButton></li>))}</ul></section>
      )}

      <section aria-labelledby="pays"><h2 id="pays" className="mb-2 font-medium">Recent simulated payments</h2>
        {d.payments.length === 0 ? <Empty title="Nothing simulated yet">Run a scenario above.</Empty> : (
          <ul className="card divide-y divide-line/60 p-0">{d.payments.map((p) => (
            <li key={p.id}><Link href={`/lab?payment=${p.id}#inspect`} aria-current={p.id === selected ? "true" : undefined} className={`flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-forest-900/50 ${p.id === selected ? "bg-forest-900/60" : ""}`}>
              <span className="min-w-0"><span className="block truncate">{p.label ?? p.id}</span><span className="text-xs text-muted">attempt {p.attempt} · net <Money minor={Number(p.net)} /></span></span>
              <Badge tone={tone(p.status)}>{p.status.replace("_", " ")}</Badge></Link></li>))}</ul>
        )}</section>

      {selected && (
        <section id="inspect" className="space-y-4" aria-label="Payment detail" data-testid="inspect">
          <div className="card"><h2 className="mb-2 font-medium">Events received</h2>
            <ul className="divide-y divide-line/60 text-sm">{d.events.map((e) => (
              <li key={e.id} className="py-2"><div className="flex items-center justify-between gap-2"><span>{e.type}</span><Badge tone={tone(e.status)}>{e.status}</Badge></div>
                <p className="text-xs text-muted">{e.provider_event_id} · delivered {e.delivery_count}× · processed in {e.tries} {e.tries === 1 ? "try" : "tries"}{e.outcome ? ` · ${e.outcome}` : ""}</p>
                {e.status === "dead" && <div className="mt-2"><ActionButton action={requeueAction} fields={{ id: e.id }}>Requeue</ActionButton></div>}</li>))}</ul></div>
          <div className="card"><h2 className="mb-2 font-medium">Ledger (append-only; only “Reset lab” removes it)</h2>
            {d.ledger.length === 0 ? <p className="text-sm text-muted">No money recorded.</p> : (
              <ul className="space-y-1 text-sm">{d.ledger.map((l) => <li key={l.id} className="flex justify-between"><span>{l.kind}{l.refund_id ? ` ${l.refund_id}` : ""}</span><Money minor={Number(l.amount_minor)} sign tone /></li>)}</ul>)}</div>
          <div className="card"><h2 className="mb-2 font-medium">Event log</h2>
            <ol className="space-y-1.5 text-xs">{d.log.map((l) => <li key={l.id} className={l.level === "error" ? "text-danger" : l.level === "warn" ? "text-warn" : "text-muted"}>{l.message}{l.from_status && l.to_status && l.from_status !== l.to_status ? ` (${l.from_status} → ${l.to_status})` : ""}</li>)}</ol></div>
        </section>
      )}
    </div>
  );
}
