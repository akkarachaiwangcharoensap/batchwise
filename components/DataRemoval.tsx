"use client";
import Button from "./ui/Button";
import { useRef, useState } from "react";
import { storageSize } from "@/lib/format";
import type { RemovalTarget } from "@/lib/types";
import { DATA_CHANGED, type DatasetRefreshControl } from "./useDatasetRefresh";

type Preview = {
  fingerprint: string;
  items: number;
  flyers: number;
  comparisons: number;
  archived: number;
  historyOnly: boolean;
  entries?: number;
  records?: number;
  files?: number;
  bytes?: number;
  products?: number;
  geographies?: number;
  metadataRecords?: number;
  dependencies?: {
    items: number;
    comparisons: number;
    archived: number;
    entries: number;
  };
};
export default function DataRemoval({
  target,
  targets,
  clearDataset,
  files,
  triggerLabel = "Delete",
  disabled = false,
  label,
  control,
  onRemoved,
}: {
  target?: RemovalTarget;
  targets?: RemovalTarget[];
  clearDataset?: RemovalTarget["dataset"];
  files?: { kind: "backups" | "downloads"; ids?: string[]; all?: true };
  triggerLabel?: string;
  disabled?: boolean;
  label: string;
  control: DatasetRefreshControl;
  onRemoved: (message: string) => void;
}) {
  const selection = targets ?? (target ? [target] : []);
  const dataset = clearDataset ?? selection[0]?.dataset;
  const available = !!(
    selection.length ||
    clearDataset ||
    files?.all ||
    files?.ids?.length
  );
  const multiple =
    !!clearDataset ||
    !!files?.all ||
    (files?.ids?.length ?? selection.length) > 1;
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const pending = useRef(false);
  const { status, busy, running, token, setToken, update, setMaintenanceBusy } =
    control;
  const remaining = preview
    ? files
      ? (preview.files ?? 0)
      : (preview.entries ?? selection.length) +
        (preview.items ?? 0) +
        (preview.records ?? 0) +
        (preview.flyers ?? 0) +
        (preview.comparisons ?? 0) +
        (preview.archived ?? 0) +
        (preview.products ?? 0) +
        (preview.geographies ?? 0) +
        (preview.metadataRecords ?? 0) +
        Object.values(preview.dependencies ?? {}).reduce(
          (sum, count) => sum + count,
          0,
        )
    : 0;
  const needsToken = status?.refresh.mode === "token";
  async function request(remove: boolean) {
    if (pending.current || !available || (remove && !preview)) return;
    setOpen(true);
    if (needsToken && !token.trim()) return;
    pending.current = true;
    setWorking(true);
    setMaintenanceBusy(true);
    setError("");
    try {
      const response = await fetch("/api/datasets/cleanup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          ...(files
            ? { files }
            : clearDataset
              ? { clear: clearDataset }
              : selection.length === 1
                ? { target: selection[0] }
                : { targets: selection }),
          fingerprint: remove ? preview!.fingerprint : null,
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Could not review this update.");
      if (remove) {
        setOpen(false);
        setPreview(null);
        setToken("");
        const storage = body.storageWarning
          ? ` ${body.storageWarning}`
          : body.compacted
            ? ` Database storage compacted${body.reclaimedBytes > 0 ? `; reclaimed ${storageSize(body.reclaimedBytes)}` : ""}.`
            : "";
        onRemoved(
          files
            ? `${body.removedFiles} files permanently deleted. Reclaimed ${storageSize(body.reclaimedBytes ?? 0)}.${body.fileWarning ? ` ${body.fileWarning}` : ""}`
            : `${label} deleted${body.dependencies && Object.values(body.dependencies as Record<string, number>).some((n) => n > 0) ? " with dependent comparisons" : ""}. Recovery backups were saved.${storage}`,
        );
        window.dispatchEvent(new Event(DATA_CHANGED));
        await update();
      } else setPreview(body);
    } catch (error) {
      setPreview(null);
      setError((error as Error).message);
    } finally {
      pending.current = false;
      setWorking(false);
      setMaintenanceBusy(false);
    }
  }
  return (
    <div className={`data-removal${open ? " is-open" : ""}`}>
      <button
        type="button"
        className="link-btn action-danger data-delete"
        aria-label={`Delete ${label}`}
        aria-expanded={open}
        disabled={
          disabled || busy || running || !status?.refresh.enabled || !available
        }
        onClick={() => void request(false)}
      >
        {triggerLabel}
      </button>
      {open && (
        <div
          className="removal-preview"
          role="region"
          aria-label={`Delete ${label}`}
        >
          <h4>
            {files
              ? "Permanently delete these files?"
              : clearDataset
                ? "Clear this entire dataset?"
                : multiple
                  ? "Delete selected groups?"
                  : "Delete this data group?"}
          </h4>
          {needsToken && (
            <label className="cleanup-option">
              Editing access token
              <input
                type="password"
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
          )}
          {preview && (
            <>
              <dl>
                {files ? (
                  <>
                    <dt>Files</dt>
                    <dd>{preview.files}</dd>
                    <dt>Storage</dt>
                    <dd>{storageSize(preview.bytes ?? 0)}</dd>
                  </>
                ) : (
                  <>
                    <dt>
                      {dataset === "statscan"
                        ? "Monthly observations"
                        : dataset === "flyers"
                          ? "Remaining offers"
                          : "Product links"}
                    </dt>
                    <dd>
                      {(dataset === "statscan"
                        ? (preview.records ?? 0)
                        : (preview.items ?? 0)
                      ).toLocaleString()}
                    </dd>
                    {dataset === "flyers" && (
                      <>
                        <dt>Flyers</dt>
                        <dd>{(preview.flyers ?? 0).toLocaleString()}</dd>
                      </>
                    )}
                    {dataset === "matcher" && (
                      <>
                        <dt>Regional comparison records</dt>
                        <dd>{(preview.comparisons ?? 0).toLocaleString()}</dd>
                        <dt>Archived products</dt>
                        <dd>{(preview.archived ?? 0).toLocaleString()}</dd>
                      </>
                    )}
                    {!!preview.metadataRecords && (
                      <>
                        <dt>Supporting records</dt>
                        <dd>{preview.metadataRecords.toLocaleString()}</dd>
                      </>
                    )}
                    {clearDataset === "statscan" && (
                      <>
                        <dt>Product definitions</dt>
                        <dd>{preview.products ?? 0}</dd>
                        <dt>Regions</dt>
                        <dd>{preview.geographies ?? 0}</dd>
                      </>
                    )}
                    <dt>{multiple ? "Update entries" : "Update entry"}</dt>
                    <dd>{preview.entries ?? selection.length}</dd>
                  </>
                )}
              </dl>
              {preview.dependencies &&
                Object.values(preview.dependencies).some((n) => n > 0) && (
                  <div className="data-cascade-preview">
                    <h4>Also deleted automatically</h4>
                    <dl>
                      <dt>Dependent product links</dt>
                      <dd>{preview.dependencies.items.toLocaleString()}</dd>
                      <dt>Regional comparison records</dt>
                      <dd>
                        {preview.dependencies.comparisons.toLocaleString()}
                      </dd>
                      <dt>Archived products</dt>
                      <dd>{preview.dependencies.archived.toLocaleString()}</dd>
                      <dt>Comparison update entries</dt>
                      <dd>{preview.dependencies.entries.toLocaleString()}</dd>
                    </dl>
                  </div>
                )}
              {files ? (
                <p>
                  These files are permanently removed. There is no backup of
                  this deletion. Live datasets and personal watchlists are kept.
                </p>
              ) : (
                <>
                  {clearDataset ? (
                    <p>
                      This clears all stored{" "}
                      {dataset === "statscan"
                        ? "monthly-average observations, products, regions and import history"
                        : dataset === "flyers"
                          ? "flyer offers, store/location records and update history"
                          : "product links, comparison records, archives and build history"}
                      , including entries outside the recent list. Curated seed
                      files and personal watchlists are kept.
                    </p>
                  ) : preview.historyOnly ? (
                    <p>
                      The selected data has no remaining stored records. Only
                      the update history will be removed.
                    </p>
                  ) : (
                    <p>
                      {dataset === "statscan"
                        ? "Observations supplied by newer imports stay. Dependent comparisons and their empty update entries are removed in the same action. A later source refresh may restore deleted observations."
                        : dataset === "flyers"
                          ? "Offers saved by newer updates stay. Dependent comparisons and their empty update entries are removed automatically. Your watchlist stays saved, but removed offers may lose their product page and verified availability."
                          : "Flyer prices, monthly averages and your watchlist stay. Deleted comparisons can be rebuilt with Rebuild comparisons."}
                    </p>
                  )}
                  {clearDataset === "statscan" && (
                    <p>
                      Comparisons become unavailable until monthly averages are
                      loaded and matching is rebuilt. Flyer browsing stays
                      available.
                    </p>
                  )}
                  <p className="fineprint">
                    A backup is saved before deletion. Database files are
                    compacted automatically afterward. Recovery backups take
                    additional space and can be managed separately below.
                  </p>
                </>
              )}
              {remaining > 0 ? (
                <Button
                  type="button"
                  variant="danger"
                  className="cleanup-remove"
                  disabled={busy || running}
                  onClick={() => void request(true)}
                >
                  {files
                    ? "Permanently delete files"
                    : clearDataset
                      ? "Clear all data in this dataset"
                      : multiple
                        ? "Delete selected groups"
                        : "Delete entire group"}
                </Button>
              ) : (
                <p>Nothing remains to delete.</p>
              )}
            </>
          )}
          {!preview && !working && (
            <Button
              type="button"
              disabled={busy || running || (needsToken && !token.trim())}
              onClick={() => void request(false)}
            >
              Review data to delete
            </Button>
          )}
          <Button
            type="button"
            disabled={working}
            onClick={() => {
              setOpen(false);
              setPreview(null);
              setError("");
            }}
          >
            Cancel
          </Button>
          {working && (
            <p role="status">
              {preview ? "Deleting update…" : "Checking data for this update…"}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
