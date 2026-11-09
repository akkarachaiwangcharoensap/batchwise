"use client";

import Link from "next/link";
import DataPanel from "./DataPanel";
import FlyerRefresh from "./FlyerRefresh";
import { PlannerLink } from "./PlannerActions";
import { useDatasetRefresh } from "./useDatasetRefresh";

export default function Settings({ returnTo }: { returnTo: string }) {
  const control = useDatasetRefresh();
  return (
    <>
      <header className="nav nav--simple">
        <nav className="nav__inner" aria-label="Main navigation">
          <Link className="nav__back" href={returnTo}>
            ← Browse
          </Link>
          <span className="nav__brand">Flyers</span>
          <PlannerLink />
        </nav>
      </header>
      <main className="settings-page">
        <section className="hero">
          <p className="eyebrow">Your workspace</p>
          <h1>Settings</h1>
          <p>Manage updates and understand where your prices come from.</p>
        </section>
        <section
          className="settings-section"
          aria-labelledby="flyer-updates-title"
        >
          <div>
            <h2 id="flyer-updates-title">Flyer updates</h2>
            <p>
              Fetch the latest flyers for your configured locations. Updates run
              in the background, so you can keep shopping.
            </p>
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
              Your filters, sort order and cart are remembered in this browser.
              Change filters or choose Reset filters while browsing. Your
              reference province changes price comparisons, not the available
              stores.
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
