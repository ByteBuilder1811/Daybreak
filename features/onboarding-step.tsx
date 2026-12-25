"use client";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { ArrowLeft, LoaderCircle, Plus } from "lucide-react";
import { FieldErrors } from "@/components/form";
import { onboardingStepAction } from "@/server/actions";
import type { ActionState } from "@/lib/schemas";

/**
 * One onboarding step. There is a single way forward: if the form has been filled in it is saved first,
 * so nobody loses what they typed by pressing the wrong button.
 */
export function StepForm({ step, action, keyField, addLabel, hasItems, children }: {
  step: number; action: (s: ActionState, fd: FormData) => Promise<ActionState>;
  /** the field that means "this form is being used"; omit when the step always saves */
  keyField?: string; addLabel?: string; hasItems?: boolean; children: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [filled, setFilled] = useState(!keyField);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const check = () => keyField && setFilled(String(new FormData(form.current!).get(keyField) ?? "").trim() !== "");

  const go = (to: number) => { const fd = new FormData(); fd.set("step", String(to)); return onboardingStepAction(fd); };
  const save = async () => {
    const res = await action(undefined, new FormData(form.current!));
    setErrors(res?.fieldErrors ?? {});
    setError(res?.error ?? "");
    if (res?.error) return false;
    if (keyField) { form.current?.reset(); setFilled(false); }
    return true;
  };
  const valid = () => form.current!.reportValidity();

  return (
    <FieldErrors.Provider value={errors}>
      <form ref={form} onInput={check} onSubmit={(e) => { e.preventDefault(); if (valid()) start(async () => { if ((await save()) && !addLabel) await go(step + 1); }); }}>
        {children}
        {addLabel && <button type="submit" disabled={pending || !filled} className="btn-ghost mt-5"><Plus size={18} aria-hidden />{addLabel}</button>}
        {error && <p role="alert" className="mt-4 rounded-[0.625rem] bg-negative/12 px-3.5 py-2.5 text-[0.9375rem] text-negative">{error}</p>}
        <div className="mt-8 flex items-center justify-between gap-3 border-t border-line pt-5">
          {step > 0 ? <button type="button" className="btn-quiet -ml-3" disabled={pending} onClick={() => start(() => go(step - 1))}><ArrowLeft size={18} aria-hidden />Back</button> : <span />}
          <button type="button" data-testid="continue" disabled={pending} className="btn-primary min-w-36"
            onClick={() => { if (filled && !valid()) return; start(async () => { if (!filled || (await save())) await go(step + 1); }); }}>
            {pending && <LoaderCircle size={18} className="animate-spin" aria-hidden />}{filled ? "Save and continue" : hasItems ? "Continue" : "Skip for now"}
          </button>
        </div>
      </form>
    </FieldErrors.Provider>
  );
}
