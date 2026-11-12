"use client";
import { useState } from "react";
import type { DataFile } from "@/lib/types";
import { formatDateTime, storageSize } from "@/lib/format";
import type { DatasetRefreshControl } from "./useDatasetRefresh";
import DataRemoval from "./DataRemoval";

export default function DataFiles({
  kind,
  entries,
  control,
}: {
  kind: "backups" | "downloads";
  entries: DataFile[];
  control: DatasetRefreshControl;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const chosen = selected.filter((id) =>
    entries.some((entry) => entry.id === id),
  );
  const title = kind === "backups" ? "Recovery backups" : "Source downloads";
  const finished = (text: string) => {
    setSelected([]);
    setMessage(text);
  };
  return (
    <section className="data-chart data-update-chart" aria-label={title}>
      <h3>{title}</h3>
      <p>
        {entries.length} files ·{" "}
        {storageSize(entries.reduce((sum, entry) => sum + entry.bytes, 0))}
      </p>
      <p className="fineprint">
        {kind === "backups"
          ? "Dataset deletion keeps recovery copies. Remove these only when you no longer need them. They are separate from live database storage."
          : "Downloaded source archives and leftover download files. Removing them keeps imported observations; a future refresh can download the source again."}
      </p>
      {message && <p role="status">{message}</p>}
      {!!entries.length && (
        <>
          <div className="data-selection-bar">
            <label>
              <input
                type="checkbox"
                aria-label={`Select all ${kind}`}
                disabled={control.busy || control.running}
                checked={chosen.length === Math.min(entries.length, 100)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? entries.slice(0, 100).map((entry) => entry.id)
                      : [],
                  )
                }
              />
              Select up to 100
            </label>
            <span>{chosen.length} selected</span>
            <DataRemoval
              key={chosen.join(",")}
              files={{ kind, ids: chosen }}
              triggerLabel="Delete selected"
              label={`selected ${kind}`}
              control={control}
              onRemoved={finished}
            />
          </div>
          <ul className="data-file-list">
            {entries.map((entry) => (
              <li key={entry.id}>
                <label className="data-entry-select">
                  <input
                    type="checkbox"
                    aria-label={`Select ${entry.name}`}
                    checked={chosen.includes(entry.id)}
                    disabled={
                      control.busy ||
                      control.running ||
                      (chosen.length >= 100 && !chosen.includes(entry.id))
                    }
                    onChange={(e) =>
                      setSelected((ids) =>
                        e.target.checked
                          ? [...ids, entry.id]
                          : ids.filter((id) => id !== entry.id),
                      )
                    }
                  />
                  <span title={entry.name}>{entry.name}</span>
                </label>
                <p>
                  {storageSize(entry.bytes)} ·{" "}
                  {formatDateTime(entry.modified_at)}
                </p>
                <DataRemoval
                  files={{ kind, ids: [entry.id] }}
                  label={entry.name}
                  control={control}
                  onRemoved={finished}
                />
              </li>
            ))}
          </ul>
          <DataRemoval
            files={{ kind, all: true }}
            triggerLabel={`Delete all ${kind}`}
            label={`all ${kind}`}
            control={control}
            onRemoved={finished}
          />
        </>
      )}
    </section>
  );
}
