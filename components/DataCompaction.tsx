"use client";
import { useRef, useState } from "react";
import { storageSize } from "@/lib/format";
import type { DatasetRefreshControl } from "./useDatasetRefresh";

export default function DataCompaction({
  dataset,
  label,
  control,
  onFinished,
}: {
  dataset: "flyers" | "matcher" | "statscan";
  label: string;
  control: DatasetRefreshControl;
  onFinished: (message: string) => void;
}) {
  const [showToken, setShowToken] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const { status, busy, running, token, setToken, setMaintenanceBusy, update } =
    control;
  async function compact() {
    if (pending.current) return;
    if (status?.refresh.mode === "token" && !token.trim()) {
      setShowToken(true);
      return;
    }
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
        body: JSON.stringify({ compact: dataset }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Could not reclaim storage.");
      setToken("");
      setShowToken(false);
      onFinished(
        body.storageWarning
          ? `${label}: ${body.storageWarning}`
          : body.reclaimedBytes > 0
            ? `${label}: reclaimed ${storageSize(body.reclaimedBytes)}. No records were removed.`
            : `${label}: already compact. No records were removed.`,
      );
      await update();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      pending.current = false;
      setWorking(false);
      setMaintenanceBusy(false);
    }
  }
  return (
    <div className="data-compaction">
      {showToken && (
        <label>
          Editing access token
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
      )}
      <button
        type="button"
        className="link-btn"
        aria-label={`Reclaim space for ${label}`}
        title="Compact database files without removing records"
        disabled={busy || running || !status?.refresh.enabled}
        onClick={() => void compact()}
      >
        {working ? "Reclaiming…" : "Reclaim space"}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
