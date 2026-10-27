import { NextResponse } from "next/server";
import { getUser } from "@/server/auth";
import { withUser } from "@/server/db";
import { exportAll } from "@/server/mutations";
import { toCsv } from "@/domain/finance/csv";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const format = new URL(req.url).searchParams.get("format") === "csv" ? "csv" : "json";
  const data = await withUser(user.id, (tx) => exportAll(tx));
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (format === "json") {
    return new NextResponse(JSON.stringify(data, null, 2), { headers: { ...headers, "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="daybreak-export.json"' } });
  }
  const t = data.transactions as Record<string, unknown>[];
  const cols = ["txn_date", "type", "status", "amount_minor", "currency", "description", "merchant", "category_id", "account_id", "transfer_account_id", "notes", "source"];
  const csv = toCsv([cols, ...t.map((r) => cols.map((c) => r[c] as string | number | null))]);
  return new NextResponse(csv, { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="daybreak-transactions.csv"' } });
}
