"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  CUSTOM_REFERENCES_KEY,
  CUSTOM_UNITS,
  parseCustomReferences,
  type CustomReference,
} from "@/lib/custom-references";
import {
  readUserValue,
  writeUserValue,
  subscribeUserData,
} from "@/lib/user-data/client";

export function useCustomReferences() {
  const raw = useSyncExternalStore(
    subscribeUserData,
    () => readUserValue(CUSTOM_REFERENCES_KEY),
    () => null,
  );
  return useMemo(() => {
    try {
      return { references: parseCustomReferences(raw), error: "" };
    } catch {
      return {
        references: [] as CustomReference[],
        error:
          "Saved custom references could not be read. Export your personal data before repairing it.",
      };
    }
  }, [raw]);
}
const empty = {
  name: "",
  price: "",
  quantity: "1",
  unit: "kg",
  date: "",
  area: "",
  notes: "",
};
export default function CustomReferences() {
  const { references, error } = useCustomReferences();
  const formRef = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [editSnapshot, setEditSnapshot] = useState("");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      formRef.current?.scrollIntoView({ block: "nearest" });
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [open, editing]);
  function save(rows: CustomReference[]) {
    try {
      parseCustomReferences(JSON.stringify(rows));
      if (!writeUserValue(CUSTOM_REFERENCES_KEY, JSON.stringify(rows)))
        throw new Error(
          "Your profile is unavailable or has conflicting changes.",
        );
      setMessage("");
      return true;
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not save reference.");
      return false;
    }
  }
  return (
    <section
      id="custom-references"
      aria-label="Custom references"
      className="settings-section custom-references"
    >
      <h2>Your price library</h2>
      <p>
        Custom · Your estimates, in CAD. These personal values are approximate
        points of reference, not Statistics Canada averages.
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          <label>
            Search custom references
            <input
              className="input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <ul>
            {references
              .filter((r) => r.name.toLowerCase().includes(query.toLowerCase()))
              .map((r) => (
                <li key={r.id} className="mb-3">
                  <div className="custom-reference-row">
                    <div>
                      <strong>{r.name}</strong> · ${r.price} / {r.quantity}{" "}
                      {r.unit} · Custom
                      {r.date ? ` · ${r.date}` : ""}
                      {r.area ? ` · ${r.area}` : ""}
                      {r.notes ? <p>{r.notes}</p> : null}
                    </div>
                    <div className="reference-actions">
                      <button
                        type="button"
                        className="reference-action"
                        aria-label={`Edit ${r.name}`}
                        onClick={() => {
                          setEditing(r.id);
                          setEditSnapshot(JSON.stringify(r));
                          setDraft({
                            ...r,
                            price: String(r.price),
                            quantity: String(r.quantity),
                          });
                          setOpen(true);
                          setMessage("");
                        }}
                      >
                        Edit
                      </button>{" "}
                      <button
                        type="button"
                        className="reference-action reference-action--danger"
                        aria-label={`Delete ${r.name}`}
                        onClick={() => setDeleting(r.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                  {deleting === r.id ? (
                    <div role="group" aria-label="Confirm reference deletion">
                      <p>
                        Delete this custom reference? Items using it will have
                        no custom comparison until you select another reference
                        or reset to the suggestion.
                      </p>
                      <button
                        className="reference-action reference-action--danger"
                        type="button"
                        onClick={() => {
                          if (save(references.filter((x) => x.id !== r.id))) {
                            setDeleting(null);
                            if (editing === r.id) {
                              setOpen(false);
                              setEditing(null);
                            }
                          }
                        }}
                      >
                        Delete reference
                      </button>{" "}
                      <button
                        className="reference-action"
                        type="button"
                        onClick={() => setDeleting(null)}
                      >
                        Cancel deletion
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
          </ul>
          {!references.length ? (
            <p>No custom references yet.</p>
          ) : !references.some((r) =>
              r.name.toLowerCase().includes(query.toLowerCase()),
            ) ? (
            <p>No references match this search.</p>
          ) : null}
          <button
            type="button"
            className="reference-action reference-action--primary"
            onClick={() => {
              setEditing(null);
              setDraft(empty);
              setOpen(true);
              setMessage("");
            }}
          >
            Add custom reference
          </button>
          {open ? (
            <form
              className="custom-reference-form"
              ref={formRef}
              onSubmit={(e) => {
                e.preventDefault();
                // Read the latest catalog so an unrelated edit is never overwritten by a stale render.
                const latest = parseCustomReferences(
                  readUserValue(CUSTOM_REFERENCES_KEY),
                );
                if (
                  editing &&
                  JSON.stringify(latest.find((r) => r.id === editing)) !==
                    editSnapshot
                ) {
                  setMessage(
                    "This reference changed while you were editing. Cancel and reopen it to use the latest value.",
                  );
                  return;
                }
                if (editing && !latest.some((r) => r.id === editing)) {
                  setMessage(
                    "This reference was deleted. Cancel and create a new entry.",
                  );
                  return;
                }
                const entry: CustomReference = {
                  ...draft,
                  name: draft.name.trim(),
                  id: editing ?? `custom:${crypto.randomUUID()}`,
                  price: Number(draft.price),
                  quantity: Number(draft.quantity),
                  unit: draft.unit as CustomReference["unit"],
                };
                if (
                  save(
                    editing
                      ? latest.map((r) => (r.id === editing ? entry : r))
                      : [...latest, entry],
                  )
                ) {
                  setOpen(false);
                  setEditing(null);
                }
              }}
            >
              <h3>
                {editing ? "Edit custom reference" : "New custom reference"}
              </h3>
              <label>
                Reference name
                <input
                  className="input"
                  required
                  maxLength={150}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </label>
              <label>
                Average price (CAD)
                <input
                  className="input"
                  required
                  type="number"
                  min="0.000001"
                  max="100000"
                  step="any"
                  value={draft.price}
                  onChange={(e) =>
                    setDraft({ ...draft, price: e.target.value })
                  }
                />
              </label>
              <label>
                Reference quantity
                <input
                  className="input"
                  required
                  type="number"
                  min="0.000001"
                  max="1000000"
                  step="any"
                  value={draft.quantity}
                  onChange={(e) =>
                    setDraft({ ...draft, quantity: e.target.value })
                  }
                />
              </label>
              <label>
                Reference unit
                <select
                  className="select"
                  value={draft.unit}
                  onChange={(e) => setDraft({ ...draft, unit: e.target.value })}
                >
                  {Object.keys(CUSTOM_UNITS).map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </label>
              <label>
                Reference date (optional)
                <input
                  className="input"
                  type="date"
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                />
              </label>
              <label>
                Area (optional)
                <input
                  className="input"
                  maxLength={150}
                  value={draft.area}
                  onChange={(e) => setDraft({ ...draft, area: e.target.value })}
                />
              </label>
              <label>
                Source notes (optional)
                <textarea
                  className="input"
                  maxLength={1000}
                  value={draft.notes}
                  onChange={(e) =>
                    setDraft({ ...draft, notes: e.target.value })
                  }
                />
              </label>
              <p>Changes apply to all your items using this reference.</p>
              <div className="reference-actions">
                <button
                  className="reference-action reference-action--primary"
                  type="submit"
                >
                  Save custom reference
                </button>
                <button
                  className="reference-action"
                  type="button"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
        </>
      )}
      {message ? <p role="alert">{message}</p> : null}
    </section>
  );
}
