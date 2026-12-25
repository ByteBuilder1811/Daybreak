import { Logo } from "@/components/logo";
import { SampleMonth } from "@/features/sample-month";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <main className="flex flex-col px-5 py-6 sm:px-10 sm:py-8">
        <Logo />
        <div className="mx-auto flex w-full max-w-[24rem] flex-1 flex-col justify-center py-10">{children}</div>
      </main>
      <aside className="m-3 hidden items-center rounded-[2.5rem] bg-hero p-12 text-hero-ink lg:flex" aria-label="Example of the Today screen"><div className="mx-auto w-full max-w-[34rem]"><SampleMonth /></div></aside>
    </div>
  );
}
