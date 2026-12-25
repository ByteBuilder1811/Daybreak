import { Logo } from "@/components/logo";

export const metadata = { title: "Offline" };

export default function Offline() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
      <Logo />
      <h1 className="mt-10 text-3xl font-semibold leading-tight">You’re offline</h1>
      <p className="mt-2 text-ink-2">Your numbers are never kept on this device, so we need a connection to show them.</p>
      {/* a full reload is the point here */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="btn-primary mt-7 self-start">Try again</a>
    </main>
  );
}
