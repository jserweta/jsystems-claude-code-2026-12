// Stage 0 of npm test (ADR-006 §3.1, TAC-08): parse the configuration and name any invalid variable.
import { ConfigError, loadEnvironment, parseConfig, resolveModelIds } from "@/server/config";

try {
  const config = parseConfig(loadEnvironment());
  const models = resolveModelIds(config);
  console.log(
    `Environment OK: models ${JSON.stringify(models)}, JEV_MODEL ${config.JEV_MODEL}, BUSINESS_DATE ${config.BUSINESS_DATE}`,
  );
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(`Missing or invalid variable(s): ${err.variables.join(", ")}`);
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}
