import type Database from "better-sqlite3";
import type { ProductChange, ProductChangeEvent } from "../types";
import { SHARED_ITEM_PROFILE } from "./server";

export function recordReferenceHistory(
  db: Database.Database,
  profile: string,
  identity: string,
  eventId: string,
  changes: ProductChange[],
  at = new Date().toISOString(),
  actor: ProductChangeEvent["actor"] = "ai",
) {
  db.prepare(
    `INSERT OR IGNORE INTO analysis_reference_history
     (profile_id,offer_identity,id,at,changes) VALUES (?,?,?,?,?)`,
  ).run(
    profile,
    identity,
    (actor === "manual" ? "personal:manual:" : "personal:") + eventId,
    at,
    JSON.stringify(changes),
  );
}

export async function recoverReferenceHistory(
  db: Database.Database,
  profile: string,
  identity: string,
) {
  // Earlier versions kept only the latest outcome. Recover it if its date is known.
  const legacy = db
    .prepare(
      `SELECT r.job_id, r.outcome, u.updated_at, u.profile_id AS data_profile FROM reference_replacements r
       LEFT JOIN user_records u ON u.profile_id IN (r.profile_id,?) AND u.key=r.choice_key
         AND u.version=r.choice_version+1
     WHERE r.profile_id=? AND r.offer_identity=? AND r.outcome IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM analysis_reference_history h
         WHERE h.profile_id IN (r.profile_id,?) AND h.offer_identity=r.offer_identity
           AND h.id='personal:' || r.job_id
       )`,
    )
    .get(SHARED_ITEM_PROFILE, profile, identity, SHARED_ITEM_PROFILE) as
    | {
        job_id: string;
        outcome: string;
        updated_at: string | null;
        data_profile: string | null;
      }
    | undefined;
  if (legacy) {
    const { before, after, status } = JSON.parse(legacy.outcome);
    if (
      (status === "updated" || status === "confirmed") &&
      typeof before === "string" &&
      typeof after === "string"
    ) {
      const at = legacy.updated_at
        ? legacy.updated_at.replace(" ", "T") + "Z"
        : (await import("../datasets/server")).getJob(legacy.job_id)
            ?.finished_at;
      if (at && Number.isFinite(Date.parse(at))) {
        recordReferenceHistory(
          db,
          legacy.data_profile === SHARED_ITEM_PROFILE
            ? SHARED_ITEM_PROFILE
            : profile,
          identity,
          legacy.job_id,
          [
            ...(status === "updated"
              ? [{ field: "reference", before, after }]
              : []),
            {
              field: "reference_mode",
              before: "Manual selection",
              after: "Automatic selection",
            },
          ],
          new Date(at).toISOString(),
        );
      }
    }
  }
}

export async function referenceHistory(
  db: Database.Database,
  profile: string,
  identity: string,
): Promise<ProductChangeEvent[]> {
  await recoverReferenceHistory(db, profile, identity);
  const rows = db
    .prepare(
      `SELECT id,at,changes FROM analysis_reference_history
     WHERE profile_id IN (?,?) AND offer_identity=? AND changes != '[]'
     ORDER BY at DESC,id DESC`,
    )
    .all(profile, SHARED_ITEM_PROFILE, identity) as {
    id: string;
    at: string;
    changes: string;
  }[];
  return rows.map(({ id, at, changes }) => ({
    id,
    at,
    actor: id.startsWith("personal:manual:") ? "manual" : "ai",
    changes: JSON.parse(changes),
  }));
}

export async function removeReferenceHistory(
  db: Database.Database,
  profile: string,
  identity: string,
  event: string,
) {
  await recoverReferenceHistory(db, profile, identity);
  if (event.startsWith("through:")) {
    db.prepare(
      `UPDATE analysis_reference_history SET changes='[]'
       WHERE profile_id IN (?,?) AND offer_identity=? AND at<=?`,
    ).run(
      profile,
      SHARED_ITEM_PROFILE,
      identity,
      new Date(event.slice(8)).toISOString(),
    );
  } else {
    db.prepare(
      `UPDATE analysis_reference_history SET changes='[]'
       WHERE profile_id IN (?,?) AND offer_identity=? AND id=?`,
    ).run(profile, SHARED_ITEM_PROFILE, identity, event);
  }
  return referenceHistory(db, profile, identity);
}
