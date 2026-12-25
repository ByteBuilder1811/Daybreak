import { NextResponse } from "next/server";
import { getUser } from "@/server/auth";
import { createPayment, createSchema, LabError } from "@/server/lab/engine";

export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } });

/** POST {amount, label?} with an Idempotency-Key header. SIMULATED payments only. */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return json({ error: "unauthorized" }, 401);
  // cookie-authenticated write: refuse cross-origin callers
  const origin = req.headers.get("origin"), host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== host)) return json({ error: "cross-origin request refused" }, 403);
  const body = createSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return json({ error: "amount must be a positive integer number of paise" }, 400);
  try {
    const r = await createPayment(user.id, req.headers.get("idempotency-key") ?? "", body.data);
    return json(r.payment, r.replayed ? 200 : 201, { "Idempotent-Replayed": String(r.replayed) });
  } catch (e) {
    if (e instanceof LabError) return json({ error: e.message }, e.http);
    throw e;
  }
}
