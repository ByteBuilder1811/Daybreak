"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "../auth";
import { withUser } from "../db";
import { requeueDead, LabError } from "./engine";
import { reconcile } from "./reconcile";
import { runScenario, type ScenarioResult } from "./sim";

export async function runScenarioAction(name: string): Promise<ScenarioResult | { error: string }> {
  const u = await requireUser();
  try {
    return await runScenario(u.id, name);
  } catch (e) {
    console.error("lab scenario failed", (e as Error).message.slice(0, 200));
    return { error: "The scenario could not run." };
  } finally {
    revalidatePath("/lab");
  }
}
export async function reconcileAction(): Promise<{ found: number; remaining: number }> {
  const u = await requireUser();
  const r = await reconcile(u.id);
  revalidatePath("/lab");
  return { found: r.found.length, remaining: r.remaining.length };
}
export async function requeueAction(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return;
  try { await requeueDead(u.id, id); } catch (e) { if (!(e instanceof LabError)) throw e; }
  revalidatePath("/lab");
}
export async function resetLabAction() {
  const u = await requireUser();
  const wipe = () => withUser(u.id, async (tx) => {
    await tx.query("SELECT id FROM lab_events FOR UPDATE"); // same lock order as the worker: events, then payments
    await tx.query("DELETE FROM lab_payments"); // cascades to events, ledger, log and provider records
    await tx.query("DELETE FROM lab_idempotency_keys");
  });
  try { await wipe(); } catch (e) { if ((e as { code?: string }).code !== "40P01") throw e; await wipe(); }
  revalidatePath("/lab");
}
