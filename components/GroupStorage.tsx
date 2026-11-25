import type { DatasetStatus } from "@/lib/types";
import { groupStorage, groupStorageSize } from "@/lib/group-storage";
import InfoTip from "./InfoTip";

export function GroupStorageHeading({
  id,
  title,
  dataset,
  status,
}: {
  id: string;
  title: string;
  dataset: "flyers" | "statscan";
  status: DatasetStatus;
}) {
  const bytes = status.overview?.storage.find(
    (entry) => entry.id === dataset,
  )?.bytes;
  return (
    <div className="data-group-heading">
      <div>
        <h3 id={id}>{title}</h3>
        <InfoTip
          label={`About ${dataset === "flyers" ? "flyer" : "monthly-average"} group sizes`}
        >
          Estimated share of database storage, proportional to its retained
          record count. Shared comparisons can overlap. Excludes backups,
          downloads and analysis files. Deleting a group may free a different
          amount.
        </InfoTip>
      </div>
      <span className="data-group-database">
        {bytes == null ? (
          "Database size unavailable"
        ) : (
          <>
            <strong>{groupStorageSize(bytes)}</strong> database
          </>
        )}
      </span>
    </div>
  );
}

export default function GroupStorage({
  status,
  dataset,
  records,
  comparisons,
}: {
  status: DatasetStatus;
  dataset: "flyers" | "statscan";
  records: number | undefined;
  comparisons: number | undefined;
}) {
  const size = groupStorage(status, dataset, records, comparisons);
  return (
    <div className="data-group-storage" aria-label="Estimated group storage">
      <p>
        Estimated retained size <strong>{groupStorageSize(size.total)}</strong>
      </p>
      <dl>
        <div>
          <dt>{dataset === "flyers" ? "Flyer data" : "Monthly averages"}</dt>
          <dd>{groupStorageSize(size.source)}</dd>
        </div>
        <div>
          <dt>Dependent comparisons</dt>
          <dd>{groupStorageSize(size.comparisons)}</dd>
        </div>
      </dl>
    </div>
  );
}
