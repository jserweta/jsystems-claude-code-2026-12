// Runs once at server start (ADR-003 §3.5): validate config, check lab.db, migrate app.db.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getConfig } = await import("./server/config");
  const { getDb } = await import("./server/db");
  const { loadThresholds } = await import("./server/thresholds");
  const config = getConfig(); // throws naming the variable (TAC-05)
  loadThresholds(config); // refuses a thresholds file pinned to another Jev model (ADR-001 §4.4)
  getDb(); // opens lab.db read-only (fails with "Run npm run db:seed") and migrates app.db
}
