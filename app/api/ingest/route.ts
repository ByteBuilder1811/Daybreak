import { NextResponse } from "next/server";
import { ingestAlert } from "@/server/ingest";
import { rateLimitHit, rateLimitOk } from "@/server/auth";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

/**
 * POST /api/ingest   Authorization: Bearer dbk_...   body: {"text": "<bank SMS>", "receivedAt": "<ISO, optional>"}
 * Designed to be called by phone automation (Android MacroDroid/Tasker/SMS-forwarder apps, iOS Shortcuts).
 * Always 200 for well-formed requests that are not transactions (so automations don't retry); 401 for bad tokens.
 */
export async function POST(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const key = `ingest:${token.slice(0, 12)}`;
  if (!rateLimitOk(key, 120)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: noStore });
  rateLimitHit(key);
  const raw = await req.text();
  if (raw.length > 4000) return NextResponse.json({ error: "too_large" }, { status: 413, headers: noStore });
  let body: { text?: unknown; receivedAt?: unknown } = {};
  const ctype = req.headers.get("content-type") ?? "";
  try {
    body = ctype.includes("application/json") ? JSON.parse(raw) : { text: raw }; // plain text bodies are accepted too
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400, headers: noStore });
  }
  if (typeof body.text !== "string" || !body.text.trim()) return NextResponse.json({ error: "missing_text" }, { status: 400, headers: noStore });
  const r = await ingestAlert(token, body.text, typeof body.receivedAt === "string" ? body.receivedAt : undefined);
  if (r.status === "unauthorized") return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: noStore });
  if (r.status === "no_account") return NextResponse.json({ error: "token_has_no_account" }, { status: 409, headers: noStore });
  return NextResponse.json(r, { headers: noStore });
}
