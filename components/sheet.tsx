"use client";
import { createContext, useCallback, useContext, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

/** Lets a form inside the sheet close it after a successful save. */
export const SheetContext = createContext<(() => void) | null>(null);
export const useSheetClose = () => useContext(SheetContext);

export function Sheet({ trigger, triggerClass = "btn-ghost", triggerLabel, title, description, children }: {
  trigger: ReactNode; triggerClass?: string; triggerLabel?: string; title: string; description?: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const close = useCallback(() => ref.current?.close(), []);
  return (
    <>
      <button type="button" className={triggerClass} aria-label={triggerLabel} aria-haspopup="dialog" onClick={() => { setOpen(true); ref.current?.showModal(); }}>{trigger}</button>
      <dialog ref={ref} className="sheet" aria-labelledby={id} onClose={() => setOpen(false)} onClick={(e) => { if (e.target === ref.current) close(); }}>
        {open && (
          <div className="p-5 sm:p-6">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div><h2 id={id} className="text-xl font-semibold leading-snug">{title}</h2>{description && <p className="mt-1 text-sm text-ink-2">{description}</p>}</div>
              <button type="button" onClick={close} aria-label="Close" className="-mr-2 -mt-1 grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl text-muted hover:bg-raised hover:text-ink"><X size={20} strokeWidth={1.75} /></button>
            </div>
            <SheetContext.Provider value={close}>{children}</SheetContext.Provider>
          </div>
        )}
      </dialog>
    </>
  );
}
