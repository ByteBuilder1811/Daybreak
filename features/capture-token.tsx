"use client";
import { useActionState, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { createIngestTokenAction } from "@/server/actions";
import { Submit } from "@/components/form";

/** Creates a capture token and shows it once, with a copy button. */
export function CaptureToken({ children }: { children: ReactNode }) {
  const [state, action] = useActionState(createIngestTokenAction, undefined);
  const [copied, setCopied] = useState(false);
  const token = state?.ok?.match(/dbk_[A-Za-z0-9_-]+/)?.[0];
  return (
    <form action={action} className="space-y-5" onSubmit={() => setCopied(false)}>
      {children}
      <Submit variant="ghost">Create capture token</Submit>
      <div aria-live="polite" className="empty:hidden">
        {state?.error && <p role="alert" className="text-negative">{state.error}</p>}
        {token && (
          <div className="rounded-[0.625rem] bg-accent-soft p-4">
            <p className="font-medium">Copy this now, it’s shown only once</p>
            <div className="mt-2 flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-surface px-3 py-2 text-sm">{token}</code>
              <button type="button" className="btn-primary shrink-0" onClick={async () => { try { await navigator.clipboard.writeText(token); setCopied(true); } catch { /* clipboard blocked: the text can still be selected */ } }}>{copied ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}{copied ? "Copied" : "Copy"}</button></div>
          </div>
        )}
      </div>
    </form>
  );
}
