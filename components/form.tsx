"use client";
import { createContext, useActionState, useContext, useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import type { ActionState } from "@/lib/schemas";
import { announceFlash, toast } from "./toast";
import { Sheet, useSheetClose } from "./sheet";

export const FieldErrors = createContext<Record<string, string>>({});
const Ctx = FieldErrors;

export function Form<S extends ActionState>({
  action, children, className, resetOnSuccess = false, inline = false,
}: {
  action: (s: S | undefined, fd: FormData) => Promise<S | undefined>;
  children: ReactNode; className?: string; resetOnSuccess?: boolean; /** keep the success message in the form instead of a toast */ inline?: boolean;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const close = useSheetClose();
  useEffect(() => {
    if (!state?.ok) return;
    if (resetOnSuccess) ref.current?.reset();
    if (!inline) toast({ text: state.ok, undo: state.undo });
    close?.();
  }, [state, resetOnSuccess, close, inline]);
  return (
    <Ctx.Provider value={state?.fieldErrors ?? {}}>
      <form ref={ref} action={formAction} className={className ?? "space-y-5"}>
        {children}
        <div aria-live="polite" className="empty:hidden">
          {state?.error && <p role="alert" className="flex gap-2 rounded-[0.625rem] bg-negative/12 px-3.5 py-2.5 text-[0.9375rem] text-negative"><CircleAlert size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />{state.error}</p>}
          {inline && !state?.error && state?.ok && <p className="flex gap-2 break-words rounded-[0.625rem] bg-positive/12 px-3.5 py-2.5 text-[0.9375rem] text-positive [overflow-wrap:anywhere]"><CircleCheck size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />{state.ok}</p>}
        </div>
      </form>
    </Ctx.Provider>
  );
}

export function Field({ label, name, hint, children }: { label: string; name: string; hint?: string; children: ReactNode }) {
  const err = useContext(Ctx)[name];
  const uid = useId(); // unique per field so repeated forms on one page never share label targets
  const note = hint || err ? `${uid}-note` : null;
  const box = useRef<HTMLDivElement>(null);
  // The control is wired up after mount instead of with cloneElement: on long streamed pages React hands us a lazy
  // child on the server, the clone is skipped, and the label would silently end up connected to nothing.
  useLayoutEffect(() => {
    const el = box.current?.querySelector("input, select, textarea");
    if (!el) return;
    el.id = uid;
    if (note) el.setAttribute("aria-describedby", note); else el.removeAttribute("aria-describedby");
    if (err) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid");
  }, [uid, note, err]);
  return (
    <div className="min-w-0" ref={box}>
      <label htmlFor={uid} className="label">{label}</label>
      {children}
      {(err || hint) && <p id={note ?? undefined} className={`mt-1.5 text-sm ${err ? "text-negative" : "text-muted"}`}>{err ?? hint}</p>}
    </div>
  );
}

export function Checkbox({ name, label, defaultChecked, hint }: { name: string; label: string; defaultChecked?: boolean; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-[0.9375rem]">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5" />
      <span className="font-medium">{label}{hint && <span className="mt-0.5 block text-sm font-normal text-muted">{hint}</span>}</span>
    </label>
  );
}

export function Submit({ children, variant = "primary", className = "" }: { children: ReactNode; variant?: "primary" | "ghost" | "danger" | "quiet"; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={`${{ primary: "btn-primary", ghost: "btn-ghost", danger: "btn-danger", quiet: "btn-quiet" }[variant]} ${className}`}>
      {pending && <LoaderCircle size={18} className="animate-spin" aria-hidden />}{children}
    </button>
  );
}

/** Destructive action behind a confirmation. `action` is a server action taking FormData. */
export function ConfirmButton({
  action, fields, label, title, message, confirmLabel = "Delete", variant = "danger",
}: {
  action: (fd: FormData) => void | Promise<void>; fields: Record<string, string>; label: ReactNode; title: string; message: string; confirmLabel?: string; variant?: "danger" | "ghost" | "quiet";
}) {
  return (
    <Sheet trigger={label} triggerClass={{ danger: "btn-danger", ghost: "btn-ghost", quiet: "btn-quiet" }[variant]} title={title}>
      <ConfirmBody action={action} fields={fields} message={message} confirmLabel={confirmLabel} />
    </Sheet>
  );
}
function ConfirmBody({ action, fields, message, confirmLabel }: { action: (fd: FormData) => void | Promise<void>; fields: Record<string, string>; message: string; confirmLabel: string }) {
  const close = useSheetClose();
  return (
    <form action={async (fd) => { await action(fd); announceFlash(); close?.(); }}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <p className="text-[0.9375rem] text-ink-2">{message}</p>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => close?.()}>Cancel</button>
        <Submit variant="danger">{confirmLabel}</Submit>
      </div>
    </form>
  );
}

/** Plain server-action button (no confirmation). */
export function ActionButton({ action, fields, children, variant = "ghost" }: { action: (fd: FormData) => void | Promise<void>; fields: Record<string, string>; children: ReactNode; variant?: "ghost" | "primary" | "quiet" }) {
  return (
    <form action={async (fd) => { await action(fd); announceFlash(); }}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Submit variant={variant}>{children}</Submit>
    </form>
  );
}
