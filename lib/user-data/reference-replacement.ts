import type Database from "better-sqlite3";
import {
  choiceKey,
  initialPriceUnit,
  matchKind,
  restoreReferenceSuggestions,
  type PersonalChoice,
} from "../benchmark-display";
import {
  CUSTOM_PREFIX,
  CUSTOM_REFERENCES_KEY,
  parseCustomReferences,
} from "../custom-references";
import { referenceArea } from "../reference-geography";
import type { FlyerItem } from "../types";
import { PROVINCE_KEY } from "./contract";
import { recordReferenceHistory } from "./reference-history";
import { appliedReferences } from "../reference-preview";
import { NON_FOOD } from "../categories";
import {
  knownProfile,
  openUserDb,
  PROFILE_COOKIE,
  writeUserData,
  readUserData,
  SHARED_ITEM_PROFILE,
} from "./server";

type ProfileRecord = { value: string | null; version: number };
type Intent = {
  item_id: number;
  job_id: string;
  offer_identity: string;
  choice_key: string;
  choice_version: number;
  area_version: number;
  province: string;
  postal: string;
  before_label: string;
  outcome: string | null;
  clarification?: string | null;
};
type ReferenceOutcome = {
  status: "pending" | "updated" | "confirmed" | "kept";
  before: string;
  after?: string;
  reason?: string;
};

function record(
  db: Database.Database,
  profile: string,
  key: string,
): ProfileRecord {
  return (
    readUserData(db, profile).records.find((row) => row.key === key) ?? {
      value: null,
      version: 0,
    }
  );
}

export async function withRequestProfile<T>(
  req: Request,
  run: (db: Database.Database, profile: string) => T,
): Promise<T | undefined> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (
    (origin &&
      origin !== `${url.protocol}//${req.headers.get("host") ?? url.host}`) ||
    ["cross-site", "same-site"].includes(
      req.headers.get("sec-fetch-site") ?? "",
    )
  )
    return;
  const token = req.headers
    .get("cookie")
    ?.split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(PROFILE_COOKIE + "="))
    ?.slice(PROFILE_COOKIE.length + 1);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return;
  const db = openUserDb();
  try {
    const id = knownProfile(db, token);
    if (id) return await run(db, id);
  } finally {
    db.close();
  }
}

export function removedReferenceVersion(
  db: Database.Database,
  profile: string,
  item: FlyerItem,
) {
  const saved = record(db, profile, choiceKey(item));
  const choice = JSON.parse(saved.value ?? "null") as PersonalChoice | null;
  if (choice && !choice.productId && choice.referenceMode !== "automatic")
    return saved.version;
}

export function restoreReferenceForAnalysis(
  db: Database.Database,
  profile: string,
  item: FlyerItem,
  jobId: string,
  expectedVersion: number,
): boolean {
  const identity = item.product_correction?.identity;
  if (!identity) return false;
  return db
    .transaction(() => {
      const key = choiceKey(item);
      const saved = record(db, profile, key);
      if (saved.version !== expectedVersion) return false;
      const choice = JSON.parse(saved.value ?? "null") as PersonalChoice | null;
      const restored = restoreReferenceSuggestions(choice);
      if (restored === choice) return false;
      writeUserData(db, profile, [
        { key, version: saved.version, value: JSON.stringify(restored) },
      ]);
      recordReferenceHistory(db, SHARED_ITEM_PROFILE, identity, jobId, [
        {
          field: "reference_mode",
          before: "Reference removed",
          after: "Automatic suggestions",
        },
      ]);
      return true;
    })
    .immediate();
}

export function prepareReferenceReplacement(
  db: Database.Database,
  profile: string,
  item: FlyerItem,
  postal: string,
  province: string,
): Omit<Intent, "job_id" | "outcome"> | undefined {
  const identity = item.product_correction?.identity;
  if (!identity) return;
  return db.transaction(() => {
    const key = choiceKey(item);
    const saved = record(db, profile, key);
    const choice = JSON.parse(saved.value ?? "null") as PersonalChoice | null;
    if (!choice || choice.referenceMode === "automatic") return;
    const area = record(db, profile, PROVINCE_KEY);
    const custom = choice.productId.startsWith(CUSTOM_PREFIX);
    const label = custom
      ? parseCustomReferences(
          record(db, profile, CUSTOM_REFERENCES_KEY).value,
        ).find((ref) => ref.id === choice.productId)?.name
      : choice.benchmark?.product_name;
    return {
      item_id: item.item_id,
      offer_identity: identity,
      choice_key: key,
      choice_version: saved.version,
      area_version: area.version,
      province: province || referenceArea(area.value ?? ""),
      postal,
      before_label:
        (!choice.productId ? "No reference" : label) ??
        (custom ? "Custom reference" : "Saved Statistics Canada reference"),
    };
  })();
}

export function saveReferenceReplacement(
  db: Database.Database,
  profile: string,
  intent: Omit<Intent, "job_id" | "outcome">,
  jobId: string,
) {
  db.prepare(
    `INSERT INTO reference_replacements (
    profile_id,item_id,job_id,offer_identity,choice_key,choice_version,area_version,province,postal,before_label
  ) VALUES (?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(profile_id,item_id) DO UPDATE SET
    job_id=excluded.job_id,offer_identity=excluded.offer_identity,choice_key=excluded.choice_key,
    choice_version=excluded.choice_version,area_version=excluded.area_version,province=excluded.province,
    postal=excluded.postal,before_label=excluded.before_label,outcome=NULL,clarification=NULL
  WHERE reference_replacements.job_id <> excluded.job_id`,
  ).run(
    profile,
    intent.item_id,
    jobId,
    intent.offer_identity,
    intent.choice_key,
    intent.choice_version,
    intent.area_version,
    intent.province,
    intent.postal,
    intent.before_label,
  );
}

export function referenceReplacementStatus(
  db: Database.Database,
  profile: string,
  itemId: number,
  currentJobId?: string,
): ReferenceOutcome | undefined {
  const intent = db
    .prepare(
      "SELECT * FROM reference_replacements WHERE profile_id=? AND item_id=?",
    )
    .get(profile, itemId) as Intent | undefined;
  if (
    !intent ||
    intent.clarification ||
    (intent.outcome && currentJobId && intent.job_id !== currentJobId)
  )
    return;
  return intent.outcome
    ? (JSON.parse(intent.outcome) as ReferenceOutcome)
    : { status: "pending", before: intent.before_label };
}

/** Commit only the profile's requested, successfully verified job, with compare-and-swap. */
export async function reconcileReferenceReplacements(
  db: Database.Database,
  profile: string,
) {
  const pending = db
    .prepare(
      "SELECT * FROM reference_replacements WHERE profile_id=? AND outcome IS NULL",
    )
    .all(profile) as Intent[];
  if (!pending.length) return;
  const [{ completedItemAnalysisSnapshot, getJob }, { getItem }] =
    await Promise.all([import("../datasets/server"), import("../query")]);
  for (const intent of pending) {
    if (intent.clarification) {
      const job = getJob(intent.job_id);
      if (job && ["queued", "running"].includes(job.status)) continue;
      const [{ recoveryOperation }, { reconcileClarificationReference }] =
        await Promise.all([
          import("../analysis-recovery"),
          import("./clarification-reference"),
        ]);
      const state = await recoveryOperation({
        action: "inspect",
        item_id: intent.item_id,
      });
      if (state.recovery)
        await reconcileClarificationReference(db, profile, state.recovery);
      else
        db.prepare(
          "UPDATE reference_replacements SET outcome=? WHERE profile_id=? AND item_id=? AND job_id=? AND outcome IS NULL",
        ).run(
          JSON.stringify({
            status: "review",
            reason:
              "Reference needs review: the saved analysis is no longer available. Submit the description again.",
          }),
          profile,
          intent.item_id,
          intent.job_id,
        );
      continue;
    }
    const job = getJob(intent.job_id);
    if (job && ["queued", "running"].includes(job.status)) continue;
    const snapshot = completedItemAnalysisSnapshot(
      intent.job_id,
      intent.item_id,
    );
    const item = snapshot
      ? getItem(intent.item_id, intent.postal, intent.province)
      : null;
    const proposal = item?.provenance?.proposal;
    const reference = item?.product_correction?.reference;
    const benchmark = item
      ? appliedReferences(intent.postal, intent.province, true)(item).benchmark
      : null;
    const verified =
      item &&
      item.product_correction?.identity === intent.offer_identity &&
      choiceKey(item) === intent.choice_key &&
      item.provenance?.automatic?.status === "extracted" &&
      item.provenance?.automatic?.analysis_snapshot === snapshot &&
      proposal &&
      !proposal.issues.length &&
      ["updated", "confirmed"].includes(
        proposal.application?.reference_status ?? "",
      ) &&
      reference?.replacement_eligible === true &&
      benchmark?.method === "verified_analysis" &&
      benchmark.product_id === reference.product_id &&
      benchmark.benchmark_price != null;
    const verifiedExclusion =
      item &&
      item.product_correction?.identity === intent.offer_identity &&
      choiceKey(item) === intent.choice_key &&
      item.provenance?.automatic?.analysis_snapshot === snapshot &&
      proposal?.application?.reference_status === "excluded" &&
      NON_FOOD.includes(item.category);
    db.transaction(() => {
      const intentStillCurrent = db
        .prepare(
          "SELECT 1 FROM reference_replacements WHERE profile_id=? AND item_id=? AND job_id=? AND outcome IS NULL",
        )
        .get(profile, intent.item_id, intent.job_id);
      if (!intentStillCurrent) return;
      const saved = record(db, profile, intent.choice_key);
      const area = record(db, profile, PROVINCE_KEY);
      let outcome: ReferenceOutcome;
      if (
        saved.version !== intent.choice_version ||
        area.version !== intent.area_version
      ) {
        outcome = {
          status: "kept",
          before: intent.before_label,
          reason: "Your reference or area changed while analysis was running.",
        };
      } else if (verifiedExclusion && item) {
        const previous = JSON.parse(
          saved.value ?? "null",
        ) as PersonalChoice | null;
        writeUserData(db, profile, [
          {
            key: intent.choice_key,
            version: saved.version,
            value: JSON.stringify({
              ...previous,
              referenceMode: "manual",
              source: "none",
              productId: "",
              customReference: undefined,
              benchmark: null,
              generation: "",
              offerRevision: item.offer_revision,
            }),
          },
        ]);
        outcome = {
          status: "updated",
          before: intent.before_label,
          after: "No grocery reference",
          reason: "Verified flyer evidence identifies a non-food product.",
        };
        recordReferenceHistory(
          db,
          SHARED_ITEM_PROFILE,
          intent.offer_identity,
          intent.job_id,
          [{ field: "reference", before: intent.before_label, after: null }],
        );
      } else if (!verified || !item || !reference || !benchmark) {
        outcome = {
          status: "kept",
          before: intent.before_label,
          reason: snapshot
            ? "The run did not verify a compatible replacement for this offer and area."
            : "Analysis did not finish with a verified result.",
        };
      } else {
        const previous = JSON.parse(
          saved.value ?? "null",
        ) as PersonalChoice | null;
        const choice: PersonalChoice = {
          referenceMode: "automatic",
          source: "statscan",
          productId: reference.product_id,
          kind: matchKind(benchmark),
          quantity: "",
          quantityUnit: initialPriceUnit(item),
          pricingMode: "stored",
          assumed: false,
          generation: reference.generation,
          benchmark,
          offerRevision: item.offer_revision,
        };
        writeUserData(db, profile, [
          {
            key: intent.choice_key,
            version: saved.version,
            value: JSON.stringify(choice),
          },
        ]);
        outcome = {
          status:
            previous?.productId === reference.product_id
              ? "confirmed"
              : "updated",
          before: intent.before_label,
          after: reference.series,
        };
        const changes = [
          ...(outcome.status === "updated"
            ? [
                {
                  field: "reference",
                  before: intent.before_label,
                  after: reference.series,
                },
              ]
            : []),
          {
            field: "reference_mode",
            before: previous?.productId
              ? "Manual selection"
              : "Reference removed",
            after: "Automatic selection",
          },
          ...(previous?.quantity
            ? [
                {
                  field: "comparison_quantity",
                  before: `${previous.quantity} ${previous.quantityUnit}`,
                  after: "Flyer quantity",
                },
              ]
            : []),
          ...(previous?.pricingMode && previous.pricingMode !== "stored"
            ? [
                {
                  field: "comparison_basis",
                  before:
                    previous.pricingMode === "rate"
                      ? "Price per unit"
                      : "Package price",
                  after: "Flyer price basis",
                },
              ]
            : []),
          ...(previous?.assumed
            ? [
                {
                  field: "comparison_assumption",
                  before: "Assumed flyer quantity",
                  after: "Verified flyer quantity",
                },
              ]
            : []),
          ...(previous?.kind && previous.kind !== choice.kind
            ? [
                {
                  field: "reference_match",
                  before: previous.kind === "exact" ? "Exact" : "Approximate",
                  after: choice.kind === "exact" ? "Exact" : "Approximate",
                },
              ]
            : []),
        ];
        recordReferenceHistory(
          db,
          SHARED_ITEM_PROFILE,
          intent.offer_identity,
          intent.job_id,
          changes,
        );
      }
      db.prepare(
        "UPDATE reference_replacements SET outcome=? WHERE profile_id=? AND item_id=? AND job_id=?",
      ).run(JSON.stringify(outcome), profile, intent.item_id, intent.job_id);
    }).immediate();
  }
}
