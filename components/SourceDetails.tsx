import DisclosureTitle from "@/components/DisclosureTitle";
import type { DatasetStatus } from "@/lib/types";
import { formatDateTime } from "@/lib/format";
import { referenceMonth } from "@/lib/reference-geography";

const date = (value?: string | null) =>
  value ? formatDateTime(value) : "Not updated yet";
export default function SourceDetails({ status }: { status: DatasetStatus }) {
  const matcher = status.datasets.matcher;
  return (
    <details className="quiet-details source-details">
      <summary className="disclosure-trigger">
        <DisclosureTitle>About the data</DisclosureTitle>
      </summary>
      <div className="source-cards">
        <section>
          <h3>Flyer offers</h3>
          <p>
            Products, prices, images and offer dates from store flyers. New
            updates can change prices or remove offers.
          </p>
          <dl>
            <dt>Last update</dt>
            <dd>{date(status.flyers?.finished_at)}</dd>
            <dt>When to update</dt>
            <dd>When new flyers are available, usually weekly.</dd>
          </dl>
        </section>
        <section>
          <h3>Monthly averages</h3>
          <p>
            Published Statistics Canada average retail prices. These give
            historical context for a flyer price and include sales and
            promotions.
          </p>
          <dl>
            <dt>Latest month</dt>
            <dd>
              {status.datasets.statscan
                ? referenceMonth(status.datasets.statscan.latest_month)
                : "Not loaded"}
            </dd>
            <dt>Last checked</dt>
            <dd>
              {date(
                status.lastCheck?.checked_at ??
                  status.datasets.statscan?.finished_at,
              )}
            </dd>
            <dt>When to update</dt>
            <dd>Check weekly. New prices are published monthly.</dd>
          </dl>
        </section>
        <section>
          <h3>Matching and comparisons</h3>
          <p>
            Matching links a flyer product to a suitable monthly-average
            product. A comparison also needs a clear quantity so both prices can
            use the same unit.
          </p>
          <dl>
            <dt>Status</dt>
            <dd>
              {!matcher
                ? "No active comparisons"
                : matcher.ready
                  ? "Up to date"
                  : "Needs updating after a source change"}
            </dd>
            <dt>Products linked</dt>
            <dd>
              {matcher
                ? `${matcher.matched.toLocaleString()} of ${matcher.rows_read.toLocaleString()}`
                : "Not available"}
            </dd>
            <dt>Prices comparable</dt>
            <dd>
              {matcher ? matcher.comparable.toLocaleString() : "Not available"}
            </dd>
            <dt>When to update</dt>
            <dd>After flyer offers or monthly averages change.</dd>
          </dl>
          <p className="fineprint">
            A linked product can still lack a comparison if its quantity or
            reference price is missing. Uncertain matches stay unlinked.
          </p>
        </section>
      </div>
      <p className="fineprint">
        Storage is split between flyer offers, monthly-average records and the
        links/calculations used for comparisons. Personal watchlists are saved
        separately on this server, connected by this browser’s profile cookie.
      </p>
    </details>
  );
}
