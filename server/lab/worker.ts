import "server-only";
import { drainAll } from "./engine";

const g = globalThis as typeof globalThis & { __labWorker?: NodeJS.Timeout };

/** In-process polling worker. SKIP LOCKED makes it safe to run several instances. */
export function startLabWorker(intervalMs = 1000) {
  if (g.__labWorker || process.env.LAB_WORKER === "off") return;
  let busy = false;
  g.__labWorker = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await drainAll(); } catch (e) { console.error("lab worker", (e as Error).message.slice(0, 200)); } finally { busy = false; }
  }, intervalMs);
  g.__labWorker.unref?.();
}
