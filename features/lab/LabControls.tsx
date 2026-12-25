"use client";
import { useState, useTransition } from "react";
import { CheckCircle2, Play, XCircle } from "lucide-react";
import { reconcileAction, runScenarioAction } from "@/server/lab/actions";
import type { ScenarioResult } from "@/server/lab/sim";

export function LabControls({ scenarios }: { scenarios: { name: string; title: string; description: string }[] }) {
  const [results, setResults] = useState<Record<string, ScenarioResult>>({});
  const [running, setRunning] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();

  const run = (names: string[]) => start(async () => {
    setMsg("");
    for (const n of names) {
      setRunning(n);
      const r = await runScenarioAction(n);
      if ("error" in r) setMsg(r.error);
      else setResults((x) => ({ ...x, [n]: r }));
    }
    setRunning(null);
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={pending} onClick={() => run(scenarios.map((s) => s.name))}><Play size={16} aria-hidden /> Run all scenarios</button>
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => start(async () => { const r = await reconcileAction(); setMsg(`Reconciliation: ${r.found} mismatch${r.found === 1 ? "" : "es"} found, ${r.remaining} left.`); })}>Reconcile with provider</button>
      </div>
      <p aria-live="polite" className="text-sm text-muted">{running ? `Running: ${scenarios.find((s) => s.name === running)?.title}…` : msg}</p>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
        {scenarios.map((s) => {
          const r = results[s.name];
          const passed = r?.checks.every((c) => c.pass);
          return (
            <li key={s.name} className="px-4 py-4 sm:px-5" data-testid={`scenario-${s.name}`} data-result={r ? (passed ? "pass" : "fail") : "none"}>
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0"><p className="font-medium">{s.title}</p><p className="mt-0.5 text-sm text-muted">{s.description}</p></div>
                <button type="button" className="btn-ghost shrink-0" disabled={pending} onClick={() => run([s.name])} aria-label={`Run ${s.title}`}>{running === s.name ? "Running" : r ? "Run again" : "Run"}</button>
              </div>
              {r && (
                <ul className="mt-3 space-y-1.5 text-[0.9375rem]">
                  {r.checks.map((c) => (
                    <li key={c.label} className={`flex items-start gap-2 ${c.pass ? "text-positive" : "text-negative"}`}>
                      {c.pass ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-label="passed" /> : <XCircle size={16} className="mt-0.5 shrink-0" aria-label="failed" />}<span>{c.label}</span>
                    </li>
                  ))}
                  <li><a className="link" href={`/lab?payment=${r.paymentId}#inspect`}>Inspect events and ledger</a></li>
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
