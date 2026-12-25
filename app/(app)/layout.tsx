import { Nav } from "@/components/nav";
import { CurrencyProvider } from "@/components/currency";
import { Toaster } from "@/components/toast";
import { requireOnboarded, withPage } from "@/server/page";
import { getCategories } from "@/server/dashboard";
import { getPending } from "@/server/review";
import { ReviewPrompt } from "@/features/review/ReviewPrompt";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireOnboarded();
  const r = await withPage(async (c) => ({ pending: await getPending(c, 5), cats: await getCategories(c), p: c.profile, today: c.today }));
  return (
    <CurrencyProvider currency={r.p.currency} today={r.today}>
      <a href="#main" className="btn-primary sr-only z-50 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <div className="flex min-h-dvh">
        <Nav pendingReview={r.pending.total} />
        <main id="main" className="min-w-0 flex-1 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 sm:px-8 sm:pt-8 md:pb-14">
          <div className="mx-auto w-full max-w-[72rem]">{children}</div>
        </main>
        <ReviewPrompt items={r.pending.items} total={r.pending.total} cats={r.cats} currency={r.p.currency} mode={r.p.review_mode} timezone={r.p.timezone} />
      </div>
      <Toaster />
    </CurrencyProvider>
  );
}
