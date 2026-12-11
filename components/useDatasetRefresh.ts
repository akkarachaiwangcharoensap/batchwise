"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DatasetStatus, Job } from "@/lib/types";

export const DATA_CHANGED = "flyer:datasets-changed";

/** One status poller and transient credential shared by settings refresh controls and the Data panel. */
export function useDatasetRefresh() {
  const [status, setStatus] = useState<DatasetStatus | null>(null);
  const [error, setError] = useState("");
  const [statusError, setStatusError] = useState("");
  const [busyDataset, setBusyDataset] = useState<string | null>(null);
  const [maintenanceBusy, setMaintenanceBusy] = useState(false);
  const [token, setToken] = useState("");
  const generation = useRef<string | null>(null);
  const activeJobs = useRef(new Set<string>());
  const submitting = useRef(false);
  const latestCheck = useRef(0);
  const checking = useRef(false);
  const update = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    const check = ++latestCheck.current;
    try {
      const res = await fetch("/api/datasets", {
        cache: "no-store",
        signal: AbortSignal.timeout(35000),
      });
      if (!res.ok)
        throw new Error("Couldn’t check update availability. Try again.");
      const next = (await res.json()) as DatasetStatus;
      if (check !== latestCheck.current) return;
      let completed = false;
      for (const job of next.jobs) {
        if (["queued", "running"].includes(job.status))
          activeJobs.current.add(job.id);
        else if (activeJobs.current.delete(job.id)) completed = true;
      }
      if (
        completed ||
        (generation.current && generation.current !== next.datasets.generation)
      )
        window.dispatchEvent(new Event(DATA_CHANGED));
      generation.current = next.datasets.generation;
      setStatus(next);
      setStatusError("");
    } catch (e) {
      if (check === latestCheck.current) setStatusError((e as Error).message);
    } finally {
      checking.current = false;
    }
  }, []);
  const running =
    status?.jobs.some((j) => ["queued", "running"].includes(j.status)) ?? false;
  useEffect(() => {
    void update();
    const timer = window.setInterval(
      () => void update(),
      running ? 2000 : 30000,
    );
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [update, running]);

  async function refresh(
    dataset: string,
    force = false,
    postal?: string,
    flyerIds?: string[],
  ) {
    if (submitting.current || running) return false;
    submitting.current = true;
    setBusyDataset(dataset);
    setError("");
    try {
      const res = await fetch(`/api/datasets/${dataset}/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          force,
          ...(postal ? { postal } : {}),
          ...(flyerIds !== undefined ? { flyerIds } : {}),
        }),
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(body.error ?? "Refresh failed to start. Try again.");
      const job = body as Job;
      activeJobs.current.add(job.id);
      setStatus((old) =>
        old
          ? {
              ...old,
              jobs: [job, ...old.jobs.filter((j) => j.dataset !== dataset)],
            }
          : old,
      );
      setToken("");
      await update();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      submitting.current = false;
      setBusyDataset(null);
    }
  }
  return {
    status,
    error: error || statusError,
    setError,
    busyDataset,
    busy: busyDataset !== null || maintenanceBusy,
    setMaintenanceBusy,
    running,
    token,
    setToken,
    update,
    refresh,
  };
}

export type DatasetRefreshControl = ReturnType<typeof useDatasetRefresh>;
