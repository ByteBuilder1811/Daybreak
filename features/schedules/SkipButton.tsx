"use client";
import { Submit } from "@/components/form";
import { useSheetClose } from "@/components/sheet";

/** Skips one occurrence and closes the sheet it sits in. */
export function SkipButton({ action, id }: { action: (fd: FormData) => Promise<void>; id: string }) {
  const close = useSheetClose();
  return <form action={async (fd) => { await action(fd); close?.(); }}><input type="hidden" name="id" value={id} /><input type="hidden" name="skip" value="1" /><Submit variant="quiet">Skip it this time</Submit></form>;
}
