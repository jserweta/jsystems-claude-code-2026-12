import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseEnv } from "node:util";
import { defaultMigrationsDir, migrate } from "@/server/db/migrate";

const appRoot = process.cwd();
const file = path.join(appRoot, ".env.local");
const env = { ...(existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {}), ...process.env };
const argDir = process.argv.indexOf("--data-dir");
const dataDir = path.resolve(appRoot, argDir > 0 ? (process.argv[argDir + 1] ?? "") : env.DATA_DIR || "./data");
const appDb = path.join(dataDir, "app.db");

const db = new DatabaseSync(appDb, { timeout: 5000, enableForeignKeyConstraints: true });
try {
  db.exec("PRAGMA journal_mode = WAL");
  const applied = migrate(db, defaultMigrationsDir(appRoot));
  const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  console.log(`app.db at ${appDb}: applied [${applied.join(", ")}], user_version ${user_version}`);
} finally {
  db.close();
}
