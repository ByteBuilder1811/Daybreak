export const metadata = { title: "Offline" };

export default function Offline() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 text-center">
      <p className="font-display text-3xl text-lime">Daybreak</p>
      <h1 className="mt-6 text-2xl font-semibold">You’re offline</h1>
      <p className="mt-2 text-sm text-muted">Your numbers are never stored on this device, so we can’t show them without a connection. Reconnect and try again.</p>
      <a href="/" className="btn-primary mx-auto mt-6">Try again</a>
    </main>
  );
}
