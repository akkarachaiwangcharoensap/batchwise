"use client";
import Button from "./ui/Button";
import DisclosureTitle from "@/components/DisclosureTitle";

import { useState, useSyncExternalStore } from "react";
import {
  downloadUserData,
  restoreUserData,
  userDataStatus,
  serverUserDataStatus,
  subscribeUserData,
} from "@/lib/user-data/client";

export default function PersonalData() {
  const [importFile, setImportFile] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const personal = useSyncExternalStore(
    subscribeUserData,
    userDataStatus,
    serverUserDataStatus,
  );
  return (
    <section className="settings-section">
      <h2>Your saved data</h2>
      <p>
        Watchlists, shopping lists, filters, flyer download selections and
        comparison choices are stored on this server. This browser’s profile
        cookie connects you to them.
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
        Keep this site’s cookies to retain access. Profiles do not sync between
        devices. Legacy browser data is kept as an import backup.
      </p>
      <p>
        Exports include your watchlists, shopping lists, filters, flyer download
        selections, custom reference library and saved comparison choices. Flyer
        datasets and AI evidence are managed separately in Flyers &amp;
        analysis. Your reference library is private; references selected for
        product listings are shared.
      </p>
      <Button
        icon="download"
        onClick={downloadUserData}
        disabled={!personal.ready}
      >
        Export personal data
      </Button>
      <details className="quiet-details">
        <summary className="disclosure-trigger">
          <DisclosureTitle>
            Restore personal data from an export
          </DisclosureTitle>
        </summary>
        <p>
          Import replaces matching personal records in this profile. Export your
          current data first if you want to keep a copy. Restoring saved
          comparison choices can update references shared on product listings.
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
        <Button
          icon="upload"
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
        </Button>
        <p role="status">{importMessage}</p>
      </details>
    </section>
  );
}
