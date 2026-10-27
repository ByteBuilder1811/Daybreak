"use client";
import { cloneElement, createContext, isValidElement, useActionState, useContext, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/lib/schemas";

const Ctx = createContext<Record<string, string>>({});

export function Form<S extends ActionState>({
  action, children, className, resetOnSuccess = false, successText,
}: {
  action: (s: S | undefined, fd: FormData) => Promise<S | undefined>;
  children: ReactNode; className?: string; resetOnSuccess?: boolean; successText?: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && resetOnSuccess) ref.current?.reset(); }, [state, resetOnSuccess]);
  return (
    <Ctx.Provider value={state?.fieldErrors ?? {}}>
      <form ref={ref} action={formAction} className={className ?? "space-y-4"}>
        {children}
        <div aria-live="polite">
          {state?.error && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{state.error}</p>}
          {!state?.error && state?.ok && <p className="rounded-xl border border-mint/30 bg-mint/10 px-3 py-2 text-sm text-mint">{successText ?? state.ok}</p>}
        </div>
      </form>
    </Ctx.Provider>
  );
}

export function Field({ label, name, hint, children }: { label: string; name: string; hint?: string; children: ReactNode }) {
  const err = useContext(Ctx)[name];
  const uid = useId(); // unique per field so repeated forms on one page never share label targets
  const control = isValidElement(children) ? cloneElement(children as ReactElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>, { id: uid, "aria-invalid": err ? true : undefined }) : children;
  return (
    <div>
      <label htmlFor={uid} className="label">{label}</label>
      {control}
      {hint && !err && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {err && <p className="mt-1 text-xs text-danger">{err}</p>}
    </div>
  );
}

export function Checkbox({ name, label, defaultChecked, hint }: { name: string; label: string; defaultChecked?: boolean; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-1 size-4 accent-lime" />
      <span>{label}{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
    </label>
  );
}

export function Submit({ children, variant = "primary" }: { children: ReactNode; variant?: "primary" | "ghost" | "danger" }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={variant === "primary" ? "btn-primary" : variant === "ghost" ? "btn-ghost" : "btn-danger"}>
      {pending ? "Working…" : children}
    </button>
  );
}

/** Destructive action behind an accessible confirmation dialog. `action` is a server action taking FormData. */
export function ConfirmButton({
  action, fields, label, title, message, confirmLabel = "Delete", variant = "danger",
}: {
  action: (fd: FormData) => void | Promise<void>; fields: Record<string, string>; label: ReactNode; title: string; message: string; confirmLabel?: string; variant?: "danger" | "ghost";
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={variant === "danger" ? "btn-danger" : "btn-ghost"} onClick={() => { dlg.current?.showModal(); setOpen(true); }}>{label}</button>
      <dialog ref={dlg} onClose={() => setOpen(false)} aria-labelledby="dlg-title" className="m-auto w-[min(92vw,26rem)] rounded-2xl border border-line bg-ink-800 p-6 text-cream backdrop:bg-black/70">
        {open && (
          <form action={action} className="space-y-4">
            {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <h2 id="dlg-title" className="text-lg font-semibold">{title}</h2>
            <p className="text-sm text-muted">{message}</p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => dlg.current?.close()}>Cancel</button>
              <button type="submit" className="btn-danger">{confirmLabel}</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

/** Plain server-action button (no confirmation). */
export function ActionButton({ action, fields, children, variant = "ghost" }: { action: (fd: FormData) => void | Promise<void>; fields: Record<string, string>; children: ReactNode; variant?: "ghost" | "primary" }) {
  return (
    <form action={action}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Submit variant={variant}>{children}</Submit>
    </form>
  );
}
