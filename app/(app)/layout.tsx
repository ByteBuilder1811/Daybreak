import { Nav } from "@/components/nav";
import { requireOnboarded, withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { getPending } from "@/server/review";
import { ReviewPrompt } from "@/features/review/ReviewPrompt";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireOnboarded();
  const r = await withPage(async (c) => ({ pending: await getPending(c, 5), cats: await getCategories(c), p: c.profile }));
  return (
    <div className="flex min-h-dvh">
      <Nav pendingReview={r.pending.total} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-6 sm:px-6 md:pb-10">{children}</main>
      <ReviewPrompt items={r.pending.items} total={r.pending.total} cats={r.cats} currency={r.p.currency} mode={r.p.review_mode} timezone={r.p.timezone} />
    </div>
  );
}
