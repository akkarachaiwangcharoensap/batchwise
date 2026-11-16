"use client";
import DisclosureTitle from "@/components/DisclosureTitle";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import {
  downloadUserData,
  restoreUserData,
  userDataStatus,
  serverUserDataStatus,
  subscribeUserData,
} from "@/lib/user-data/client";
import FlyerRefresh from "./FlyerRefresh";
import { useDatasetRefresh } from "./useDatasetRefresh";

export default function Settings({ browseFrom }: { browseFrom?: string }) {
  const control = useDatasetRefresh();
  const [importFile, setImportFile] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const personal = useSyncExternalStore(
    subscribeUserData,
    userDataStatus,
    serverUserDataStatus,
  );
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
          <h2>Custom references</h2>
          <p>Manage your own average unit prices for product comparisons.</p>
          <Link className="btn" href="/references">
            Manage custom references
          </Link>
        </section>
        <section className="settings-section">
          <h2>Your saved data</h2>
          <p>
            Watchlists, shopping lists, filters and comparison choices are
            stored on this server. This browser’s profile cookie connects you to
            them.
          </p>
          <p role="status">
            {personal.error
              ? "Some changes could not be saved. See the saved-data message above."
              : personal.pending
                ? "Saving changes…"
                : personal.ready
                  ? "All changes saved to the database."
                  : "Saved data is unavailable."}
          </p>
          <p>
            Keep this site’s cookies to retain access. Profiles do not sync
            between devices. Legacy browser data is kept as an import backup.
          </p>
          <button
            className="btn"
            onClick={downloadUserData}
            disabled={!personal.ready}
          >
            Export personal data
          </button>
          <details className="quiet-details">
            <summary className="disclosure-trigger">
              <DisclosureTitle>
                Restore personal data from an export
              </DisclosureTitle>
            </summary>
            <p>
              Import replaces matching personal records in this profile. Export
              your current data first if you want to keep a copy.
            </p>
            <label>
              Personal data export{" "}
              <input
                type="file"
                accept="application/json,.json"
                onChange={async (event) => {
                  setImportFile("");
                  setImportMessage("");
                  const file = event.target.files?.[0];
                  if (!file) return;
                  if (file.size > 8_000_000) {
                    setImportMessage("The export file is too large.");
                    return;
                  }
                  try {
                    setImportFile(await file.text());
                    setImportMessage(`Ready to import ${file.name}.`);
                  } catch {
                    setImportMessage("Could not read this file.");
                  }
                }}
              />
            </label>
            <button
              className="btn"
              disabled={
                !importFile ||
                !personal.ready ||
                personal.pending ||
                personal.conflict
              }
              onClick={() => {
                try {
                  const count = restoreUserData(importFile);
                  setImportMessage(
                    `Importing ${count} personal records. Check the save status above.`,
                  );
                  setImportFile("");
                } catch (error) {
                  setImportMessage(
                    error instanceof Error
                      ? error.message
                      : "Could not import data.",
                  );
                }
              }}
            >
              Replace matching records from export
            </button>
            <p role="status">{importMessage}</p>
          </details>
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
