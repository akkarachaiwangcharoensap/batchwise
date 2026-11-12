"use client";

import Link from "next/link";
import FlyerRefresh from "./FlyerRefresh";
import { useDatasetRefresh } from "./useDatasetRefresh";

export default function Settings({ browseFrom }: { browseFrom?: string }) {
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
          </div>
          <FlyerRefresh control={control} browseFrom={browseFrom} />
        </section>
        <section className="settings-section">
          <h2>Data management</h2>
          <p>
            Manage flyer offers, monthly averages, comparisons, backups and
            downloads in one place.
          </p>
          <Link
            className="btn"
            href={`/data${browseFrom ? `?from=${encodeURIComponent(browseFrom)}` : ""}`}
          >
            Manage data
          </Link>
        </section>
      </main>
    </>
  );
}
