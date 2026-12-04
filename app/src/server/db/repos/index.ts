import "server-only";
import { getConfig } from "../../config";
import { getDb } from "../index";
import { CaseRepo } from "./case-repo";
import { ChatRepo } from "./chat-repo";
import { DecisionRepo } from "./decision-repo";
import { HistoryRepo, OrderRepo } from "./order-repo";

export { CaseRepo, ChatRepo, DecisionRepo, HistoryRepo, OrderRepo };

/** Repositories bound to the configured DATA_DIR connections (ADR-003 §3.3). */
export function getRepos() {
  const { labRead, appWrite, appRead } = getDb();
  return {
    config: getConfig(),
    orders: new OrderRepo(labRead, appRead),
    history: new HistoryRepo(labRead, appRead),
    cases: new CaseRepo(appWrite),
    casesRead: new CaseRepo(appRead),
    chat: new ChatRepo(appWrite),
    decisions: new DecisionRepo(appWrite),
  };
}
