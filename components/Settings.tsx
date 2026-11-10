"use client";

import Link from "next/link";
import DataPanel from "./DataPanel";
import FlyerRefresh from "./FlyerRefresh";
import { useDatasetRefresh } from "./useDatasetRefresh";

export default function Settings({ returnTo }: { returnTo: string }) {
  const control = useDatasetRefresh();
  return (
    <>
      <main className="settings-page">
        <section className="hero">
          <h1>Settings</h1>
          <p>Update your location, flyers and price reference data.</p>
        </section>
        <section
          className="settings-section"
          aria-labelledby="flyer-updates-title"
        >
          <div>
            <h2 id="flyer-updates-title">Location & flyers</h2>
            <p>Enter your postal code to update the available flyers.</p>
          </div>
          <FlyerRefresh control={control} />
        </section>
        <section
          className="settings-section"
          aria-labelledby="preferences-title"
        >
          <div>
            <h2 id="preferences-title">Browsing preferences</h2>
            <p>
              Your filters, sort order and watchlist are remembered in this
              browser. Change filters or choose Reset filters while browsing.
              Your reference province changes price comparisons, not the
              available stores.
            </p>
          </div>
          <Link className="btn" href={returnTo}>
            Return to browsing
          </Link>
        </section>
        <DataPanel control={control} />
      </main>
    </>
  );
}
