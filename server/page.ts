import "server-only";
import { redirect } from "next/navigation";
import { requireUser } from "./auth";
import { withUser, type Tx } from "./db";
import { getProfile, todayFor, type Profile } from "./data";

export interface PageCtx { uid: string; email: string; tx: Tx; profile: Profile; today: string }

/** Authenticated page data access under RLS. */
export async function withPage<T>(fn: (c: PageCtx) => Promise<T>): Promise<T> {
  const user = await requireUser();
  return withUser(user.id, async (tx) => {
    const profile = await getProfile(tx, user.id);
    return fn({ uid: user.id, email: user.email, tx, profile, today: todayFor(profile) });
  });
}

export async function requireOnboarded() {
  const user = await requireUser();
  const done = await withUser(user.id, async (tx) => (await getProfile(tx, user.id)).onboarding_done);
  if (!done) redirect("/onboarding");
}
