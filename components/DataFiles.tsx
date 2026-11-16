"use client";
import DisclosureTitle from "@/components/DisclosureTitle";

import { useState } from "react";
import type { DataFile } from "@/lib/types";
import { formatDateTime, storageSize } from "@/lib/format";
import type { DatasetRefreshControl } from "./useDatasetRefresh";
import DataPagination, { useDataPage } from "./DataPagination";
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
  const paging = useDataPage(entries);
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const chosen = selected.filter((id) =>
    paging.entries.some((entry) => entry.id === id),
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
          <details className="data-files-pages">
            <summary className="disclosure-trigger">
              <DisclosureTitle>Browse files</DisclosureTitle>
            </summary>
            <div className="data-selection-bar">
              <label>
                <input
                  type="checkbox"
                  aria-label={`Select all ${kind}`}
                  disabled={control.busy || control.running}
                  checked={chosen.length === paging.entries.length}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? paging.entries.map((entry) => entry.id)
                        : [],
                    )
                  }
                />
                Select this page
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
              {paging.entries.map((entry) => (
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
            <DataPagination
              label={title}
              paging={paging}
              disabled={control.busy || control.running}
              onChange={(page) => {
                setSelected([]);
                paging.setPage(page);
              }}
            />
          </details>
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
