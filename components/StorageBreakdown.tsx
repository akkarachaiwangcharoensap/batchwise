import type { DatasetStatus } from "@/lib/types";
import { storageSize } from "@/lib/format";

export default function StorageBreakdown({
  status,
}: {
  status: DatasetStatus;
}) {
  const files = status.overview?.files;
  const entries = [
    ...(status.overview?.storage ?? []),
    {
      id: "backups",
      label: "Recovery backups",
      bytes: files
        ? files.backups.reduce((sum, file) => sum + file.bytes, 0)
        : null,
    },
    {
      id: "downloads",
      label: "Retained downloads",
      bytes: files
        ? files.downloads.reduce((sum, file) => sum + file.bytes, 0)
        : null,
    },
  ];
  const measured = entries.filter((entry) => entry.bytes !== null);
  const total = measured.reduce((sum, entry) => sum + entry.bytes!, 0);

  return (
    <section
      className="data-chart storage-breakdown"
      aria-labelledby="storage-title"
    >
      <div className="storage-heading">
        <h3 id="storage-title">Storage by category</h3>
        <p>
          <strong>
            {measured.length ? storageSize(total) : "Not available"}
          </strong>{" "}
          measured
        </p>
      </div>
      {total > 0 && (
        <div className="storage-bar" aria-hidden="true">
          {entries.map((entry, index) =>
            entry.bytes ? (
              <span
                key={entry.id}
                className={`data-color-${index}`}
                style={{ width: `${(entry.bytes / total) * 100}%` }}
              />
            ) : null,
          )}
        </div>
      )}
      <ul className="storage-legend">
        {entries.map((entry, index) => (
          <li key={entry.id}>
            <span>
              <i className={`data-color-${index}`} aria-hidden="true" />
              {entry.label}
            </span>
            <div className="storage-controls">
              <strong>
                {entry.bytes === null ? "Not loaded" : storageSize(entry.bytes)}
              </strong>
              {entry.bytes !== null && total > 0 && (
                <small>{((entry.bytes / total) * 100).toFixed(1)}%</small>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="fineprint">
        Sizes include database files and write journals, recovery backups and
        retained source downloads. Unavailable categories are excluded from the
        measured total. Analysis files, personal data and logs are not included;
        browsing images load from the flyer source. Space is reclaimed
        automatically after deletion; empty databases keep some schema storage.
      </p>
    </section>
  );
}
