import { NextResponse } from "next/server";
import { recoveryOperation } from "@/lib/analysis-recovery";
import {
  actionBody,
  actionItem,
  type ItemActionContext,
} from "@/lib/item-action";
import { enrichmentStatus } from "@/lib/enrichment";
import { getJob } from "@/lib/datasets/server";
import { authorize, rateLimit, RequestError } from "@/lib/datasets/security";
import { withRequestProfile } from "@/lib/user-data/reference-replacement";
import {
  prepareClarificationReference,
  saveClarificationReference,
  reconcileClarificationReference,
} from "@/lib/user-data/clarification-reference";
import { referenceArea } from "@/lib/reference-geography";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

function failure(error: unknown) {
  return NextResponse.json(
    {
      error:
        error instanceof RequestError
          ? error.message
          : "Analysis recovery is unavailable. Reload and try again.",
    },
    { status: error instanceof RequestError ? error.status : 503, headers },
  );
}

function scope(value: unknown, snapshot: unknown) {
  if (
    !["weekly", "item"].includes(String(value)) ||
    typeof snapshot !== "string" ||
    !/^[a-f0-9]{64}$/.test(snapshot)
  )
    throw new RequestError(400, "Choose a current saved analysis.");
  return { scope: value, snapshot };
}

export async function GET(req: Request, context: ItemActionContext) {
  try {
    const item = await actionItem(context);
    const params = new URL(req.url).searchParams;
    const selected =
      params.has("scope") || params.has("snapshot")
        ? scope(params.get("scope"), params.get("snapshot"))
        : {};
    const result = await recoveryOperation({
      action: "inspect",
      item_id: item.item_id,
      ...selected,
    });
    if (result.recovery) {
      try {
        result.recovery.reference_result = await withRequestProfile(
          req,
          (db, profile) =>
            reconcileClarificationReference(db, profile, result.recovery!),
        );
        if (
          result.recovery.reference_query &&
          !result.recovery.reference_result
        )
          result.recovery.reference_result = {
            status: "review",
            reason:
              "Reference needs review: submit this description from this session to check your saved references.",
          };
      } catch {
        result.recovery.reference_result = {
          status: "review",
          reason:
            "Reference needs review: the reference could not be checked or saved. Retry the update.",
        };
      }
    }
    const access = enrichmentStatus(
      result.recovery?.scope === "item" ? item.item_id : undefined,
    );
    return NextResponse.json(
      {
        ...access,
        recovery: result.recovery ?? null,
        reason: result.error ?? access.reason,
      },
      { headers },
    );
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: Request, context: ItemActionContext) {
  try {
    authorize(req);
    const item = await actionItem(context);
    const body = await actionBody(
      req,
      ["key", "scope", "snapshot", "revision", "clarification"],
      ["postal", "province"],
    );
    const postal = body.postal ?? "";
    const province = body.province ?? "";
    if (
      typeof postal !== "string" ||
      (postal && !/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(postal)) ||
      typeof province !== "string" ||
      (province && !referenceArea(province))
    )
      throw new RequestError(400, "Choose a valid reference area.");
    const selected = scope(body.scope, body.snapshot);
    if (
      body.key !== item.category_key ||
      typeof body.revision !== "string" ||
      !/^(?:[a-f0-9]{64})?$/.test(body.revision) ||
      typeof body.clarification !== "string" ||
      body.clarification.length > 2000
    )
      throw new RequestError(
        400,
        "The offer or clarification is invalid. Reload and try again.",
      );
    const status = enrichmentStatus(
      body.scope === "item" ? item.item_id : undefined,
    );
    if (
      status.blocking_href ||
      (status.job && ["queued", "running"].includes(status.job.status))
    )
      throw new RequestError(
        409,
        "Wait for the running analysis to stop before retrying this product.",
      );
    if (!status.enabled) throw new RequestError(503, status.reason);
    rateLimit(`analysis-recovery:${item.item_id}`);
    let intent: ReturnType<typeof prepareClarificationReference>;
    let referenceWarning: string | undefined;
    try {
      intent = await withRequestProfile(req, (db, profile) =>
        prepareClarificationReference(
          db,
          profile,
          item,
          body.clarification,
          postal,
          province,
        ),
      );
    } catch {
      referenceWarning =
        "Reference needs review: saved references could not be read. The product update can still run.";
    }
    const result = await recoveryOperation({
      action: "retry",
      item_id: item.item_id,
      key: body.key,
      ...selected,
      revision: body.revision,
      clarification: body.clarification,
    });
    if (result.error)
      return NextResponse.json(
        { error: result.error, saved: result.saved },
        { status: result.status ?? 503, headers },
      );
    const job = result.job ? getJob(result.job.id) : null;
    if (!job)
      throw new RequestError(
        503,
        "The request was saved. Reload to check analysis progress.",
      );
    if (intent && result.submission_revision) {
      try {
        const pending = intent;
        await withRequestProfile(req, (db, profile) =>
          saveClarificationReference(
            db,
            profile,
            pending,
            job.id,
            result.submission_revision!,
          ),
        );
      } catch {
        referenceWarning =
          "Product update queued. Reference needs review: its request could not be saved. Retry after the update finishes.";
      }
    }
    return NextResponse.json(
      {
        job,
        saved: result.saved,
        ...(referenceWarning ? { referenceWarning } : {}),
      },
      { status: 202, headers },
    );
  } catch (error) {
    return failure(error);
  }
}
