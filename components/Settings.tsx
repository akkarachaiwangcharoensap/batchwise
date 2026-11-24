"use client";

import Button from "./ui/Button";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { savePrefs } from "@/lib/prefs";
import { utilityHref } from "@/lib/navigation";
import {
  userDataStatus,
  serverUserDataStatus,
  subscribeUserData,
} from "@/lib/user-data/client";
import { useBrowseContext } from "./useBrowseContext";
import PageHeader from "./ui/PageHeader";

export default function Settings({
  browseFrom,
  returnTo,
}: {
  browseFrom?: string;
  returnTo?: "/data#update";
}) {
  const [browseTo, setBrowseTo] = useBrowseContext(browseFrom);
  const router = useRouter();
  const [postal, setPostal] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const personal = useSyncExternalStore(
    subscribeUserData,
    userDataStatus,
    serverUserDataStatus,
  );
  useEffect(() => {
    setPostal(
      new URLSearchParams(browseTo.split("?")[1] ?? "").get("postal") ?? "",
    );
  }, [browseTo]);
  const dataHref = utilityHref("/data", browseTo, "update");
  return (
    <main className="settings-page">
      <PageHeader
        title="Settings"
        description="Choose the location for your flyer browsing."
        icon="settings"
      />
      <section className="settings-section" aria-labelledby="location-title">
        <h2 id="location-title">Location</h2>
        <form
          className="location-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!personal.ready || personal.pending || personal.conflict)
              return;
            const normalized = postal.replace(/\s/g, "").toUpperCase();
            if (
              normalized &&
              !/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(
                normalized,
              )
            ) {
              setError("Enter a valid Canadian postal code, such as K1A 0B1.");
              setMessage("");
              return;
            }
            const params = new URLSearchParams(browseTo.split("?")[1] ?? "");
            if (normalized) params.set("postal", normalized);
            else params.delete("postal");
            params.delete("offset");
            params.delete("limit");
            savePrefs(params.toString());
            const nextBrowse = params.size ? `/?${params}` : "/";
            setBrowseTo(nextBrowse);
            try {
              sessionStorage.setItem("flyer:navigation-browse", nextBrowse);
            } catch {
              /* ordinary links still work */
            }
            const next = new URLSearchParams({ from: nextBrowse });
            if (returnTo) next.set("returnTo", returnTo);
            router.replace(`/settings?${next}`, { scroll: false });
            setError("");
            setMessage(
              normalized
                ? `Location updated: ${normalized}. New flyers have not been downloaded.`
                : "Location filter cleared. New flyers have not been downloaded.",
            );
          }}
        >
          <label>
            Flyer postal code
            <input
              autoComplete="postal-code"
              maxLength={7}
              placeholder="e.g. K1A 0B1"
              value={postal}
              onChange={(event) => {
                setPostal(event.target.value);
                setMessage("");
                setError("");
              }}
              aria-describedby="location-help"
              aria-invalid={!!error}
            />
          </label>
          <p id="location-help">
            Save a postal code to browse nearby offers. Leave it blank to browse
            all stored locations. Saving does not download flyers or remove
            stored data.
          </p>
          <Button
            icon="location"
            type="submit"
            disabled={!personal.ready || personal.pending || personal.conflict}
          >
            Save location
          </Button>
        </form>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <Link className="btn" href={dataHref}>
          {returnTo
            ? "Return to flyers & analysis"
            : "Update flyers for this location"}
        </Link>
      </section>
      <section className="settings-section">
        <h2>Your data &amp; references</h2>
        <p>
          Personal backups and custom price references now live in Your data.
        </p>
        <div className="actions">
          <Link className="btn" href={utilityHref("/personal-data", browseTo)}>
            Your data
          </Link>
          <Link
            className="link-btn"
            href={utilityHref("/references", browseTo)}
          >
            Manage custom references
          </Link>
        </div>
      </section>
    </main>
  );
}
