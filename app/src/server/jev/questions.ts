import "server-only";
import { choice, noul } from "@typesafe-ai/sdk";
import type { JevQuestionKey } from "@/domain/vocabulary";

// Question texts (ADR-001 §4.2). CHANGE CONTROL: editing any text requires re-running the
// evaluation and re-tuning config/decision-thresholds.json (thresholds are tuned per wording).

export const JEV_QUESTIONS = {
  matches_known_issue: noul(
    "Does the problem described in `report` and `image_assessment` show the same symptom as `known_issue.text`?",
    {
      true: "the reported symptom is the symptom described in the known issue",
      false: "a different symptom, or not enough information to tell",
    },
  ),
  user_caused_damage: noul(
    "Does the evidence indicate physical damage caused by the user (drop, impact, liquid, misuse) rather than a manufacturing defect or transport damage?",
    {
      true: "user-caused physical damage",
      false: "no damage, a defect, transport damage, or cannot tell",
    },
  ),
  recommended_decision: choice(
    "Which outcome does the evidence support under a policy of: 14-day return of unused complete devices; warranty repair of defects not caused by the user?",
    {
      accept: "unused complete device for a return, or a defect not caused by the user for a complaint",
      reject: "signs of use or damage on a return, user-caused damage, or no defect",
      partial_refund: "return of a device with light signs of use or a missing item",
    },
  ),
  next_step: choice("How should this case proceed?", {
    decide_automatically: "evidence is clear and consistent, nothing essential is missing",
    send_to_human: "evidence conflicts, is unusual, or needs expert judgement",
    ask_customer:
      "essential information is missing, e.g. the description is too vague or the photo does not show the device",
  }),
} as const;

/** matches_known_issue is asked only for a covered / not-covered known issue (ADR-001 §3.6). */
export function questionsToAsk(knownIssueStatus: string | null): JevQuestionKey[] {
  const keys: JevQuestionKey[] = ["user_caused_damage", "recommended_decision", "next_step"];
  if (knownIssueStatus === "covered" || knownIssueStatus === "not_covered") keys.unshift("matches_known_issue");
  return keys;
}
