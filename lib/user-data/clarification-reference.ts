import type Database from "better-sqlite3";
import type { FlyerItem, Benchmark } from "../types";
import type {
  AnalysisRecovery,
  ClarificationReferenceResult,
} from "../analysis-recovery";
import { recoveryOperation } from "../analysis-recovery";
import {
  choiceKey,
  initialPriceUnit,
  type PersonalChoice,
} from "../benchmark-display";
import {
  CUSTOM_REFERENCES_KEY,
  parseCustomReferences,
} from "../custom-references";
import { clarificationCustomMatch } from "../analyzed-reference";
import { lookupBenchmark } from "../benchmark-lookup";
import { referenceComparison } from "../reference-comparison";
import { customComparison } from "../custom-comparison";
import { completedClarificationAnalysis, getJob } from "../datasets/server";
import { getItem } from "../query";
import { referenceArea } from "../reference-geography";
import { PROVINCE_KEY } from "./contract";
import { readUserData, writeUserData, SHARED_ITEM_PROFILE } from "./server";
import { recordReferenceHistory } from "./reference-history";

type Metadata = {
  description: string;
  revision: string;
  libraryVersion: number;
  manual: Record<string, unknown>;
};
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
  clarification: string;
  outcome: string | null;
};
const records = (db: Database.Database, profile: string) =>
  new Map(readUserData(db, profile).records.map((row) => [row.key, row]));
const value = (rows: ReturnType<typeof records>, key: string) =>
  rows.get(key) ?? { value: null, version: 0 };
function manualValues(item: FlyerItem) {
  const fields = [
    ...new Set([
      ...(item.product_correction?.manual_fields ?? []),
      ...(item.provenance?.manual_fields ?? []),
    ]),
  ].sort();
  return Object.fromEntries(
    fields.map((field) => [
      field,
      field === "quantity"
        ? item.product_correction?.quantity
        : item[field as keyof FlyerItem],
    ]),
  );
}

/** Capture revisions before enqueue; only this profile's library may be consulted later. */
export function prepareClarificationReference(
  db: Database.Database,
  profile: string,
  item: FlyerItem,
  description: string,
  postal = "",
  province = "",
) {
  if (!description.trim() || !item.product_correction?.identity) return;
  const rows = records(db, profile);
  const saved = value(rows, choiceKey(item));
  const choice = JSON.parse(saved.value ?? "null") as PersonalChoice | null;
  return {
    item_id: item.item_id,
    offer_identity: item.product_correction.identity,
    choice_key: choiceKey(item),
    choice_version: saved.version,
    area_version: value(rows, PROVINCE_KEY).version,
    province: province || referenceArea(value(rows, PROVINCE_KEY).value ?? ""),
    postal,
    before_label:
      choice?.customReference?.name ??
      choice?.benchmark?.product_name ??
      item.benchmark?.product_name ??
      "No reference",
    metadata: {
      description: description.trim(),
      revision: "",
      libraryVersion: value(rows, CUSTOM_REFERENCES_KEY).version,
      manual: manualValues(item),
    } satisfies Metadata,
  };
}

export function saveClarificationReference(
  db: Database.Database,
  profile: string,
  intent: NonNullable<ReturnType<typeof prepareClarificationReference>>,
  jobId: string,
  revision: string,
) {
  db.prepare(
    `INSERT INTO reference_replacements
    (profile_id,item_id,job_id,offer_identity,choice_key,choice_version,area_version,province,postal,before_label,clarification)
    VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(profile_id,item_id) DO UPDATE SET
    job_id=excluded.job_id,offer_identity=excluded.offer_identity,choice_key=excluded.choice_key,
    choice_version=excluded.choice_version,area_version=excluded.area_version,province=excluded.province,
    postal=excluded.postal,before_label=excluded.before_label,clarification=excluded.clarification,outcome=NULL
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
    JSON.stringify({ ...intent.metadata, revision }),
  );
}

/** A durable, idempotent reconciliation; shared selections change only after the bound job finishes. */
export async function reconcileClarificationReference(
  db: Database.Database,
  profile: string,
  recovery: AnalysisRecovery,
): Promise<ClarificationReferenceResult | undefined> {
  const intent = db
    .prepare(
      "SELECT * FROM reference_replacements WHERE profile_id=? AND item_id=? AND clarification IS NOT NULL",
    )
    .get(profile, recovery.item_id) as Intent | undefined;
  if (!intent) return;
  const metadata = JSON.parse(intent.clarification) as Metadata;
  const current =
    metadata.revision === recovery.revision &&
    metadata.description === recovery.clarification;
  if (intent.outcome) {
    if (!current) return;
    const result = JSON.parse(intent.outcome) as ClarificationReferenceResult;
    if (result.product_id) {
      const saved = JSON.parse(
        value(records(db, profile), intent.choice_key).value ?? "null",
      ) as PersonalChoice | null;
      if (
        saved?.productId !== result.product_id ||
        saved.source !== result.source
      )
        return {
          status: "kept",
          reason:
            "Your reference changed after this clarification. The current selection was kept.",
        };
    }
    return result;
  }
  const job = getJob(intent.job_id);
  if (job && ["queued", "running"].includes(job.status))
    return current
      ? {
          status: "pending",
          job_id: intent.job_id,
          reason: "Reference will be checked after the product update.",
        }
      : undefined;
  const item = getItem(intent.item_id, intent.postal, intent.province);
  const finish = (outcome: ClarificationReferenceResult) => {
    db.prepare(
      "UPDATE reference_replacements SET outcome=? WHERE profile_id=? AND item_id=? AND job_id=? AND outcome IS NULL",
    ).run(JSON.stringify(outcome), profile, intent.item_id, intent.job_id);
    return current ? outcome : undefined;
  };
  if (
    !current ||
    !item ||
    item.product_correction?.identity !== intent.offer_identity ||
    choiceKey(item) !== intent.choice_key
  )
    return finish({
      status: "kept",
      reason:
        "The offer or description changed. Your saved reference was kept.",
    });
  if (
    !recovery.clarification_applied ||
    !completedClarificationAnalysis(
      intent.job_id,
      intent.item_id,
      metadata.revision,
    )
  )
    return finish({
      status: "review",
      reason:
        "Reference needs review: the product update did not finish with a current result.",
    });
  const query = recovery.reference_query || item.name;
  const initialRevision = item.offer_revision;
  const matched = await recoveryOperation({
    action: "match_reference",
    query,
    offer: {
      name: item.name,
      category: item.category,
      storage: item.storage,
      price: item.price,
      calc_unit: item.calc_unit,
      calc_unit_price: item.calc_unit_price,
      calc_basis: item.calc_basis,
    },
  });
  if (!matched.reference_match)
    throw new Error("Reference catalogue check did not finish.");
  const statscan = matched.reference_match;
  let choice: PersonalChoice | undefined;
  let benchmark: Benchmark | null = null;
  let label: string | undefined;
  let source: "statscan" | "custom" | undefined;
  const rows = records(db, profile);
  const base = {
    referenceMode: "manual" as const,
    kind: "approximate" as const,
    quantity: "",
    quantityUnit: initialPriceUnit(item),
    pricingMode: "stored" as const,
    assumed: false,
    generation: "",
    benchmark: null,
    offerRevision: item.offer_revision,
  };
  if (statscan.status === "matched" && statscan.product_id) {
    const flyer = (item as FlyerItem & { flyer_id?: number }).flyer_id;
    const quote = flyer
      ? lookupBenchmark(
          { ...item, flyer_id: flyer },
          statscan.product_id,
          intent.postal,
          intent.province,
          false,
        )
      : null;
    if (
      quote?.selected &&
      quote.generation === statscan.generation &&
      (!item.calc_unit || quote.selected.canonical_unit === item.calc_unit)
    ) {
      benchmark = referenceComparison(item, quote, {
        pricingMode: "stored",
        kind: "approximate",
      });
      if (benchmark) {
        source = "statscan";
        label = quote.selected.original_label;
        choice = {
          ...base,
          source,
          productId: statscan.product_id,
          generation: quote.generation,
          benchmark,
        };
      }
    }
  } else {
    if (value(rows, CUSTOM_REFERENCES_KEY).version !== metadata.libraryVersion)
      return finish({
        status: "kept",
        reason:
          "Your custom references changed while updating. Submit the description again to check the current library.",
      });
    const custom = clarificationCustomMatch(
      query,
      item.calc_unit,
      parseCustomReferences(value(rows, CUSTOM_REFERENCES_KEY).value),
    );
    if (custom.status === "matched" && custom.reference) {
      source = "custom";
      label = custom.reference.name;
      choice = {
        ...base,
        source,
        productId: custom.reference.id,
        customReference: custom.reference,
      };
      benchmark = customComparison(item, choice, custom.reference);
      choice.benchmark = benchmark;
    } else {
      const reason =
        statscan.status === "ambiguous" || custom.status === "ambiguous"
          ? "More than one reference matches. Specify the reference name and package size."
          : statscan.status === "incompatible" ||
              custom.status === "incompatible"
            ? "The reference exists, but its units do not match this product."
            : statscan.status === "unavailable"
              ? "Statistics Canada could not be checked and no matching saved custom reference was found."
              : `No matching Statistics Canada or saved custom reference exists for “${query}”.`;
      return finish({
        status: "review",
        reason: `Reference needs review: ${reason}`,
      });
    }
  }
  if (!choice || !source || !label)
    return finish({
      status: "review",
      reason:
        "Reference needs review: the matched catalogue reference is no longer available.",
    });
  return db
    .transaction(() => {
      const pending = db
        .prepare(
          "SELECT 1 FROM reference_replacements WHERE profile_id=? AND item_id=? AND job_id=? AND outcome IS NULL",
        )
        .get(profile, intent.item_id, intent.job_id);
      if (!pending) return;
      const latest = records(db, profile);
      const fresh = getItem(intent.item_id, intent.postal, intent.province);
      const ignored = new Set(recovery.clarified_fields ?? []);
      const manual = fresh ? manualValues(fresh) : {};
      const changedManual = [
        ...new Set([...Object.keys(metadata.manual), ...Object.keys(manual)]),
      ].some((field) =>
        ignored.has(field)
          ? Object.hasOwn(manual, field)
          : JSON.stringify(metadata.manual[field]) !==
            JSON.stringify(manual[field]),
      );
      if (
        !fresh ||
        fresh.offer_revision !== initialRevision ||
        changedManual ||
        recovery.review?.some((note) => /newer manual/i.test(note)) ||
        value(latest, intent.choice_key).version !== intent.choice_version ||
        value(latest, PROVINCE_KEY).version !== intent.area_version ||
        (source === "custom" &&
          value(latest, CUSTOM_REFERENCES_KEY).version !==
            metadata.libraryVersion)
      )
        return finish({
          status: "kept",
          reason:
            "The product, reference, area or custom library changed while updating. Your newer choices were kept.",
        });
      const previous = JSON.parse(
        value(latest, intent.choice_key).value ?? "null",
      ) as PersonalChoice | null;
      writeUserData(db, profile, [
        {
          key: intent.choice_key,
          version: intent.choice_version,
          value: JSON.stringify(choice),
        },
      ]);
      const confirmed =
        previous?.productId === choice.productId && previous?.source === source;
      recordReferenceHistory(
        db,
        SHARED_ITEM_PROFILE,
        intent.offer_identity,
        intent.job_id,
        [{ field: "reference", before: intent.before_label, after: label! }],
      );
      return finish({
        status: confirmed ? "confirmed" : "updated",
        source,
        label,
        product_id: choice.productId,
        reason:
          benchmark?.percent_difference == null
            ? "Reference selected. Review the price, quantity or available observation before comparing."
            : source === "statscan"
              ? "Matched an existing Statistics Canada reference using your clarification."
              : statscan.status === "unavailable"
                ? "Statistics Canada was unavailable. Selected your saved custom estimate."
                : "No unique compatible Statistics Canada match was found. Selected your saved custom estimate.",
      });
    })
    .immediate();
}
