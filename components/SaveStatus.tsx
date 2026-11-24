"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  serverUserDataStatus,
  subscribeUserData,
  userDataStatus,
} from "@/lib/user-data/client";
import Icon from "./ui/Icon";

/** Always reserves the same space, including between save confirmations. */
export default function SaveStatus() {
  const status = useSyncExternalStore(
    subscribeUserData,
    userDataStatus,
    serverUserDataStatus,
  );
  const [confirmation, setConfirmation] = useState(0);
  useEffect(() => {
    const confirm = () => setConfirmation((value) => value + 1);
    window.addEventListener("flyer:saved", confirm);
    return () => window.removeEventListener("flyer:saved", confirm);
  }, []);
  useEffect(() => {
    if (status.pending || status.error) setConfirmation(0);
  }, [status.pending, status.error]);
  useEffect(() => {
    if (!confirmation || status.pending) return;
    const timer = setTimeout(() => setConfirmation(0), 3500);
    return () => clearTimeout(timer);
  }, [confirmation, status.pending]);

  const state = status.error
    ? "error"
    : status.pending
      ? "saving"
      : confirmation
        ? "saved"
        : "idle";
  const label =
    state === "error"
      ? "Could not save or load changes. Review the error message."
      : state === "saving"
        ? "Saving changes"
        : state === "saved"
          ? "Changes saved"
          : "";

  return (
    <span
      className="save-status"
      data-state={state}
      role="status"
      aria-atomic="true"
      title={label || undefined}
    >
      {state !== "idle" && (
        <Icon
          name={
            state === "error"
              ? "info"
              : state === "saving"
                ? "refresh"
                : "check"
          }
        />
      )}
      <span className="sr-only">{label}</span>
    </span>
  );
}
