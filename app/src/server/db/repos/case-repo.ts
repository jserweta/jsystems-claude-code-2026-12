import "server-only";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  CaseRecordSchema,
  FormMismatchSchema,
  ImageAssessmentSchema,
  JudgmentSchema,
  OrderSnapshotSchema,
  ProposalSchema,
  type CaseRecord,
  type FinalDecision,
  type FormMismatch,
  type ImageAssessment,
  type Judgment,
  type OrderSnapshot,
  type Proposal,
  type RuleResult,
} from "@/domain/types";
import {
  fromStoredDecision,
  fromStoredNextStep,
  toStoredDecision,
  toStoredNextStep,
  type CaseStatus,
  type CaseType,
  type Category,
  type PipelineStep,
} from "@/domain/vocabulary";
import { z } from "zod";

// Case persistence (ADR-003 §3.4, D-06). Every step writes its own output; re-running a step replaces it.

const now = () => new Date().toISOString();
const json = (v: unknown) => JSON.stringify(v);

export interface NewCase {
  businessDate: string;
  caseType: CaseType;
  orderId: number | null;
  orderItemId: number | null;
  category: Category;
  modelText: string;
  purchaseDateForm: string;
  reasonText: string | null;
}

export interface CaseListRow {
  id: string;
  createdAt: string;
  caseType: CaseType;
  modelText: string;
  status: CaseStatus;
  proposalDecision: ReturnType<typeof fromStoredDecision> | null;
  finalDecision: ReturnType<typeof fromStoredDecision> | null;
  decisionSource: "ai" | "human" | null;
}

type Row = Record<string, unknown>;

function parseJson<T>(schema: z.ZodType<T>, v: unknown): T | null {
  if (v === null || v === undefined) return null;
  return schema.parse(JSON.parse(String(v)));
}

export class CaseRepo {
  constructor(private readonly db: DatabaseSync) {}

  create(input: NewCase, id: string = randomUUID()): string {
    const t = now();
    this.db
      .prepare(
        `INSERT INTO cases (id, created_at, updated_at, business_date, status, case_type, order_id, order_item_id,
           category, model_text, purchase_date_form, reason_text, unverified, form_mismatches)
         VALUES (?, ?, ?, ?, 'processing', ?, ?, ?, ?, ?, ?, ?, ?, '[]')`,
      )
      .run(
        id,
        t,
        t,
        input.businessDate,
        input.caseType,
        input.orderId,
        input.orderItemId,
        input.category,
        input.modelText,
        input.purchaseDateForm,
        input.reasonText,
        input.orderId === null ? 1 : 0,
      );
    return id;
  }

  get(id: string): CaseRecord | null {
    const r = this.db.prepare("SELECT * FROM cases WHERE id = ?").get(id) as Row | undefined;
    if (!r) return null;
    return CaseRecordSchema.parse({
      id: r.id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      businessDate: r.business_date,
      status: r.status,
      failedStep: r.failed_step ?? null,
      caseType: r.case_type,
      orderId: r.order_id ?? null,
      orderItemId: r.order_item_id ?? null,
      productId: r.product_id ?? null,
      customerId: r.customer_id ?? null,
      category: r.category,
      modelText: r.model_text,
      purchaseDateForm: r.purchase_date_form,
      reasonText: r.reason_text ?? null,
      purchaseDateUsed: r.purchase_date_used ?? null,
      purchaseDateSource: r.purchase_date_source ?? null,
      orderSnapshot: parseJson(OrderSnapshotSchema, r.order_snapshot),
      formMismatches: parseJson(z.array(FormMismatchSchema), r.form_mismatches) ?? [],
      unverified: Number(r.unverified) === 1,
      reasonCategory: r.reason_category ?? null,
      imagePath: r.image_path ?? null,
      imageOriginalFormat: r.image_original_format ?? null,
      imageBytesIn: r.image_bytes_in ?? null,
      imageBytesOut: r.image_bytes_out ?? null,
      imageAssessment: parseJson(ImageAssessmentSchema, r.image_assessment),
      llmCostUsd: Number(r.llm_cost_usd ?? 0),
    });
  }

  saveImage(id: string, img: { path: string; originalFormat: string; bytesIn: number; bytesOut: number }): void {
    this.db
      .prepare(
        `UPDATE cases SET image_path = ?, image_original_format = ?, image_bytes_in = ?, image_bytes_out = ?, updated_at = ? WHERE id = ?`,
      )
      .run(img.path, img.originalFormat, img.bytesIn, img.bytesOut, now(), id);
  }

  saveImageAssessment(id: string, a: ImageAssessment): void {
    this.db.prepare("UPDATE cases SET image_assessment = ?, updated_at = ? WHERE id = ?").run(json(ImageAssessmentSchema.parse(a)), now(), id);
  }

  /** Rules step: order snapshot, purchase date used, mismatches and rule results (idempotent). */
  saveRules(
    id: string,
    data: {
      snapshot: OrderSnapshot | null;
      productId: number | null;
      customerId: number | null;
      purchaseDateUsed: string;
      purchaseDateSource: "order" | "form";
      mismatches: FormMismatch[];
      rules: RuleResult[];
    },
  ): void {
    this.tx(() => {
      this.db
        .prepare(
          `UPDATE cases SET order_snapshot = ?, product_id = ?, customer_id = ?, purchase_date_used = ?,
             purchase_date_source = ?, form_mismatches = ?, updated_at = ? WHERE id = ?`,
        )
        .run(
          data.snapshot ? json(OrderSnapshotSchema.parse(data.snapshot)) : null,
          data.productId,
          data.customerId,
          data.purchaseDateUsed,
          data.purchaseDateSource,
          json(data.mismatches),
          now(),
          id,
        );
      this.db.prepare("DELETE FROM rule_results WHERE case_id = ?").run(id);
      const ins = this.db.prepare(
        `INSERT INTO rule_results (case_id, rule_key, value_json, passed, is_hard, is_approximation, label_pl) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const r of data.rules) {
        ins.run(id, r.key, json(r.value ?? null), r.passed === null ? null : r.passed ? 1 : 0, r.hard ? 1 : 0, r.approximation ? 1 : 0, r.labelPl);
      }
    });
  }

  getRules(id: string): RuleResult[] {
    const rows = this.db.prepare("SELECT * FROM rule_results WHERE case_id = ? ORDER BY rowid").all(id) as Row[];
    return rows.map((r) => ({
      key: r.rule_key as RuleResult["key"],
      value: JSON.parse(String(r.value_json)),
      passed: r.passed === null ? null : Number(r.passed) === 1,
      hard: Number(r.is_hard) === 1,
      approximation: Number(r.is_approximation) === 1,
      labelPl: String(r.label_pl),
    }));
  }

  saveJudgments(id: string, judgments: Judgment[]): void {
    const t = now();
    this.tx(() => {
      this.db.prepare("DELETE FROM jev_judgments WHERE case_id = ?").run(id);
      const ins = this.db.prepare(
        `INSERT INTO jev_judgments (case_id, question_key, asked, status, answer, probability, probabilities_json,
           threshold_json, met, used_in_decision, model_snapshot, request_id, cost_usd, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const j of judgments) {
        ins.run(
          id,
          j.questionKey,
          j.asked ? 1 : 0,
          j.status,
          j.answer,
          j.probability,
          j.probabilities ? json(j.probabilities) : null,
          json(j.threshold),
          j.met ? 1 : 0,
          j.usedInDecision ? 1 : 0,
          j.modelSnapshot,
          j.requestId,
          j.costUsd,
          t,
        );
      }
    });
  }

  getJudgments(id: string): Judgment[] {
    const rows = this.db.prepare("SELECT * FROM jev_judgments WHERE case_id = ? ORDER BY rowid").all(id) as Row[];
    return rows.map((r) =>
      JudgmentSchema.parse({
        questionKey: r.question_key,
        asked: Number(r.asked) === 1,
        status: r.status,
        answer: r.answer ?? null,
        probability: r.probability ?? null,
        probabilities: r.probabilities_json ? JSON.parse(String(r.probabilities_json)) : null,
        threshold: JSON.parse(String(r.threshold_json)),
        met: Number(r.met) === 1,
        usedInDecision: Number(r.used_in_decision) === 1,
        modelSnapshot: r.model_snapshot ?? null,
        requestId: r.request_id ?? null,
        costUsd: r.cost_usd ?? null,
      }),
    );
  }

  /** Agent step: proposal + first assistant message + status proposed, in one transaction. */
  saveProposal(id: string, p: Proposal, firstMessage: { id: string; message: unknown }): void {
    const parsed = ProposalSchema.parse(p);
    const t = now();
    this.tx(() => {
      this.db.prepare("DELETE FROM proposals WHERE case_id = ?").run(id);
      this.db
        .prepare(
          `INSERT INTO proposals (case_id, decision, next_step, human_review_reasons_json, justification_md, cited_rules_json,
             conflicts_json, contradictions_json, injection_detected, fallback_used, first_message_md, model, proposal_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          toStoredDecision(parsed.decision),
          toStoredNextStep(parsed.nextStep),
          json(parsed.humanReviewReasons),
          parsed.justification_md,
          json(parsed.cited_rules),
          json(parsed.conflicts),
          json(parsed.image_description_contradictions),
          parsed.injection_detected ? 1 : 0,
          parsed.fallbackUsed ? 1 : 0,
          parsed.firstMessageMd,
          parsed.model,
          json(parsed),
          t,
        );
      this.db.prepare("DELETE FROM chat_messages WHERE case_id = ?").run(id);
      this.db
        .prepare(
          "INSERT INTO chat_messages (id, case_id, role, message_json, created_at, seq) VALUES (?, ?, 'assistant', ?, ?, 0)",
        )
        .run(firstMessage.id, id, json(firstMessage.message), t);
      this.db
        .prepare(
          "UPDATE cases SET status = 'proposed', failed_step = NULL, reason_category = ?, updated_at = ? WHERE id = ?",
        )
        .run(parsed.reason_category, t, id);
    });
  }

  getProposal(id: string): Proposal | null {
    const r = this.db.prepare("SELECT proposal_json, decision, next_step FROM proposals WHERE case_id = ?").get(id) as
      | Row
      | undefined;
    if (!r) return null;
    const p = ProposalSchema.parse(JSON.parse(String(r.proposal_json)));
    // The stored columns are authoritative.
    return { ...p, decision: fromStoredDecision(String(r.decision)), nextStep: fromStoredNextStep(String(r.next_step)) };
  }

  getFinalDecision(id: string): FinalDecision | null {
    const r = this.db.prepare("SELECT * FROM final_decisions WHERE case_id = ?").get(id) as Row | undefined;
    if (!r) return null;
    return {
      decision: fromStoredDecision(String(r.decision)),
      source: r.decision_source === "human" ? "human" : "ai",
      justification: (r.override_justification as string | null) ?? null,
      decidedAt: String(r.decided_at),
    };
  }

  setFailed(id: string, step: PipelineStep): void {
    this.db.prepare("UPDATE cases SET status = 'failed', failed_step = ?, updated_at = ? WHERE id = ?").run(step, now(), id);
  }

  /** Atomically moves a failed case to processing; false when another request already claimed it. */
  claimForRetry(id: string): boolean {
    const r = this.db
      .prepare("UPDATE cases SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'failed'")
      .run(now(), id);
    return Number(r.changes) === 1;
  }

  setProcessing(id: string): void {
    this.db.prepare("UPDATE cases SET status = 'processing', updated_at = ? WHERE id = ?").run(now(), id);
  }

  addCost(id: string, usd: number): void {
    if (!(usd > 0)) return;
    this.db.prepare("UPDATE cases SET llm_cost_usd = llm_cost_usd + ?, updated_at = ? WHERE id = ?").run(usd, now(), id);
  }

  list(opts: { limit?: number; offset?: number } = {}): CaseListRow[] {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
    const offset = Math.max(opts.offset ?? 0, 0);
    const rows = this.db
      .prepare(
        `SELECT c.id, c.created_at, c.case_type, c.model_text, c.status, p.decision AS pd, f.decision AS fd, f.decision_source AS fs
           FROM cases c LEFT JOIN proposals p ON p.case_id = c.id LEFT JOIN final_decisions f ON f.case_id = c.id
          ORDER BY c.created_at DESC, c.rowid DESC LIMIT ? OFFSET ?`,
      )
      .all(limit, offset) as Row[];
    return rows.map((r) => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      caseType: r.case_type as CaseType,
      modelText: String(r.model_text),
      status: r.status as CaseStatus,
      proposalDecision: r.pd ? fromStoredDecision(String(r.pd)) : null,
      finalDecision: r.fd ? fromStoredDecision(String(r.fd)) : null,
      decisionSource: (r.fs as "ai" | "human" | null) ?? null,
    }));
  }

  private tx(fn: () => void): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      fn();
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
}
