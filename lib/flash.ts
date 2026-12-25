/** One message carried from a server action to the toast on the next screen. */
export const FLASH_COOKIE = "flash";
export type UndoKind = "add" | "delete" | "settle" | "skip";
export interface Flash { text: string; tone?: "ok" | "error"; undo?: { kind: UndoKind; id: string } }
