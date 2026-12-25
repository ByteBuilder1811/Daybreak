import { CircleCheck } from "lucide-react";
import { withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { getPending } from "@/server/review";
import { Empty, PageHeader } from "@/components/ui";
import { ReviewCard } from "@/features/review/ReviewCard";

export const metadata = { title: "Review" };
export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const { pending, cats, cur } = await withPage(async (c) => ({ pending: await getPending(c, 100), cats: await getCategories(c), cur: c.profile.currency }));
  return (
    <div className="mx-auto max-w-[40rem]">
      <PageHeader title="Review" subtitle="Say what each payment was for, so your budgets stay right" />
      {pending.items.length === 0 ? <Empty icon={CircleCheck} title="You’re all caught up">Payments picked up from your bank’s SMS will wait here until you label them.</Empty> : (
        <ul className="space-y-4">{pending.items.map((it) => <li key={it.id} className="card"><ReviewCard item={it} cats={cats} currency={cur} /></li>)}</ul>
      )}
    </div>
  );
}
