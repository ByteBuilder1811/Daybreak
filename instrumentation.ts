export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Open the database and apply migrations at boot so the first user request isn't slow.
    const { driver } = await import("./server/db");
    await driver();
    const { startLabWorker } = await import("./server/lab/worker");
    startLabWorker();
  }
}
