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
    <div className="max-w-2xl space-y-4">
      <PageHeader title="Review" subtitle="Transactions captured from your bank alerts. Tell us what each was for so budgets and charts stay accurate." />
      {pending.items.length === 0 ? <Empty title="You're all caught up">New transactions from your bank alerts will show up here.</Empty> : (
        <ul className="space-y-4">{pending.items.map((it) => <li key={it.id}><ReviewCard item={it} cats={cats} currency={cur} /></li>)}</ul>
      )}
    </div>
  );
}
