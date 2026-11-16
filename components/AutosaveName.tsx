"use client";
import { useEffect, useRef, useState } from "react";
import SaveFeedback from "./SaveFeedback";

export default function AutosaveName({
  value,
  onSave,
}: {
  value: string;
  onSave: (name: string) => boolean;
}) {
  const [draft, setDraft] = useState(value);
  const lastValue = useRef(value);
  useEffect(() => {
    if (draft === lastValue.current) setDraft(value);
    lastValue.current = value;
  }, [value, draft]);
  const [error, setError] = useState("");
  const latest = useRef(onSave);
  useEffect(() => {
    latest.current = onSave;
  });
  const dirty = draft.trim() !== value;
  function commit() {
    if (!dirty) return;
    if (!draft.trim()) {
      setError("Enter a group name. Changes have not been saved.");
      return;
    }
    if (!latest.current(draft.trim()))
      setError("Could not save the group name. Try again.");
  }
  const commitLatest = useRef(commit);
  useEffect(() => {
    commitLatest.current = commit;
  });
  useEffect(() => {
    if (!dirty || error) return;
    const timer = setTimeout(() => commitLatest.current(), 600);
    return () => clearTimeout(timer);
  }, [draft, dirty, error]);
  return (
    <form
      className="watch-rename"
      onSubmit={(e) => {
        e.preventDefault();
        commit();
      }}
    >
      <label>
        Group name
        <input
          name="groupName"
          maxLength={100}
          required
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError("");
          }}
          onBlur={commit}
        />
      </label>
      <SaveFeedback
        error={error}
        message={dirty && !error ? "Waiting to save…" : ""}
      />
      {error && (
        <button className="link-btn" type="submit">
          Retry save
        </button>
      )}
    </form>
  );
}
