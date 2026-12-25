import { after, NextResponse } from "next/server";
import { z } from "zod";
import { drain, LabError, receiveWebhook } from "@/server/lab/engine";

export const dynamic = "force-dynamic";

/**
 * Simulated provider webhook. Headers: X-Lab-Account, X-Lab-Timestamp (ms), X-Lab-Signature (HMAC-SHA256 hex).
 * Answers 202 once the event is stored; processing happens after the response (and the worker retries).
 */
export async function POST(req: Request) {
  const account = req.headers.get("x-lab-account") ?? "";
  const raw = await req.text();
  if (raw.length > 4000) return NextResponse.json({ error: "too_large" }, { status: 413 });
  if (!z.uuid().safeParse(account).success) return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  try {
    const result = await receiveWebhook(account, Number(req.headers.get("x-lab-timestamp")), raw, req.headers.get("x-lab-signature") ?? "");
    after(() => drain(account));
    return NextResponse.json({ result }, { status: 202 });
  } catch (e) {
    if (e instanceof LabError) return NextResponse.json({ error: e.message }, { status: e.http });
    throw e;
  }
}
