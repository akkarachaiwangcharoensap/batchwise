"use client";
import Button from "./ui/Button";
import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import AppLogo from "./AppLogo";
import {
  downloadUserData,
  flushUserData,
  initializeUserData,
  loadSavedUserData,
  serverUserDataStatus,
  skipLegacyImport,
  subscribeUserData,
  userDataStatus,
  watchUserData,
} from "@/lib/user-data/client";

export default function UserDataProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const status = useSyncExternalStore(
    subscribeUserData,
    userDataStatus,
    serverUserDataStatus,
  );
  const [attempted, setAttempted] = useState(false);
  useEffect(() => {
    void initializeUserData().then(() => setAttempted(true));
    return watchUserData();
  }, []);
  if (!attempted)
    return (
      <main className="app-startup" aria-label="Loading Batchwise">
        <div className="app-startup__content" role="status">
          <AppLogo />
          <div className="app-startup__progress" aria-hidden="true" />
          <p>Getting things ready…</p>
        </div>
      </main>
    );
  return (
    <>
      {status.error ? (
        <aside className="user-data-status" role="alert">
          <p>
            {status.error}{" "}
            {status.pending
              ? "Changes remain in this tab and have not been saved to the database."
              : "Your saved data has not been overwritten."}
          </p>
          <Button
            onClick={() =>
              void (status.ready
                ? flushUserData().then(() => {
                    if (!userDataStatus().pending) void loadSavedUserData();
                  })
                : initializeUserData())
            }
            disabled={status.conflict}
          >
            Retry
          </Button>{" "}
          {status.pending && (
            <Button onClick={() => void loadSavedUserData()}>
              Discard unsaved edits and load saved data
            </Button>
          )}{" "}
          <Button onClick={downloadUserData}>
            {status.ready
              ? "Export this tab’s data"
              : "Export legacy browser data"}
          </Button>
          {!status.ready && (
            <Button onClick={() => void skipLegacyImport()}>
              Use database data without importing old browser data
            </Button>
          )}
        </aside>
      ) : null}
      <Fragment key={String(status.ready)}>{children}</Fragment>
    </>
  );
}
