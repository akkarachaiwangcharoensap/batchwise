"use client";
import Illustration from "./Illustration";
import Icon from "./ui/Icon";
import Button, { ToggleButton } from "./ui/Button";
import DisclosureTitle from "@/components/DisclosureTitle";

import Link from "next/link";
import { useEffect, useState } from "react";
import { updatePlanner, usePlanner } from "@/lib/planner-store";
import { newId, type ListEntry, type PlannerState } from "@/lib/planner";
import {
  activeOffer,
  sameProduct,
  sameSavedOffer,
  deleteGroup,
  saveToGroup,
} from "@/lib/watchlist";
import { loadPrefs } from "@/lib/prefs";
import type { FlyerItem } from "@/lib/types";
import WatchlistItem from "./WatchlistItem";
import FlyerItemSearch from "./FlyerItemSearch";
import InfoTip from "./InfoTip";
import AutosaveName from "./AutosaveName";
import ShoppingListShare from "./ShoppingListShare";
import PageHeader from "./ui/PageHeader";
import { useBrowseContext } from "./useBrowseContext";
import { containsOffer } from "@/lib/watchlist-comparison";

type Results = Record<string, { items: FlyerItem[]; truncated: boolean }>;
export default function ShoppingPlanner() {
  const { state, error: storageError } = usePlanner();
  const [results, setResults] = useState<Results>({});
  const [saved, setSaved] = useState<FlyerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [groupName, setGroupName] = useState("");
  const [need, setNeed] = useState("");
  const [searchContext, setSearchContext] = useState("");
  const [browseTo] = useBrowseContext();
  const [undo, setUndo] = useState<{ entry: ListEntry; group: string } | null>(
    null,
  );
  const list = state.lists.find((l) => l.id === state.activeList)!;
  const requestsKey = JSON.stringify(
    list.entries.map((e) => ({
      key: e.id,
      query: e.query || e.name.slice(0, 100),
      kind: "product",
      store: "",
    })),
  );
  const idsKey = list.entries
    .flatMap((e) => (e.deal ? [e.deal.item_id] : []))
    .join(",");
  useEffect(() => {
    const refresh = () => {
      const prefs = new URLSearchParams(loadPrefs() ?? ""),
        params = new URLSearchParams();
      for (const key of ["postal", "province"]) {
        const value = prefs.get(key);
        if (value) params.set(key, value);
      }
      setSearchContext(params.toString());
      setRevision((v) => v + 1);
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("flyer:datasets-changed", refresh);
    window.addEventListener("storage", refresh);
    const timer = setInterval(refresh, 300000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("flyer:datasets-changed", refresh);
    };
  }, []);
  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError("");
    setResults({});
    setSaved([]);
    async function check() {
      try {
        const requests = JSON.parse(requestsKey),
          ids = idsKey ? idsKey.split(",").map(Number) : [];
        const next: Results = {},
          rows: FlyerItem[] = [];
        for (let i = 0; i < Math.max(requests.length, ids.length); i += 40) {
          const res = await fetch("/api/planner", {
            method: "POST",
            signal: ac.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              requests: requests.slice(i, i + 40),
              ids: ids.slice(i, i + 40),
              postal:
                new URLSearchParams(loadPrefs() ?? "").get("postal") ?? "",
            }),
          });
          const body = await res.json();
          if (!res.ok) throw new Error(body.error || "Could not check prices.");
          Object.assign(next, body.results);
          rows.push(...body.saved);
        }
        if (!ac.signal.aborted) {
          setResults(next);
          setSaved(rows);
        }
      } catch (e) {
        if (!ac.signal.aborted) setError((e as Error).message);
      } finally {
        if (!ac.signal.aborted) setLoading(false);
      }
    }
    void check();
    return () => ac.abort();
  }, [requestsKey, idsKey, revision]);
  function change(fn: (p: PlannerState) => PlannerState, success = "") {
    if (updatePlanner(fn)) {
      setMessage(success);
      return true;
    }
    setMessage(
      "Could not save. Check the saved-data status or group capacity (200 items per group).",
    );
    return false;
  }
  function edit(id: string, patch: Partial<ListEntry>) {
    change((p) => ({
      ...p,
      lists: p.lists.map((l) => ({
        ...l,
        entries: l.entries.map((e) =>
          l.id === list.id && e.id === id ? { ...e, ...patch } : e,
        ),
      })),
    }));
  }
  function itemHref(id: number) {
    const prefs = new URLSearchParams(loadPrefs() ?? ""),
      qs = new URLSearchParams();
    for (const key of ["postal", "province"]) {
      const value = prefs.get(key);
      if (value) qs.set(key, value);
    }
    return `/item/${id}${qs.size ? `?${qs}` : ""}`;
  }
  const completed = list.entries.filter((e) => e.checked).length;
  const totalEntries = state.lists.reduce(
    (total, group) => total + group.entries.length,
    0,
  );
  return (
    <main className="watch-page">
      <div className="watch-heading">
        <PageHeader
          title="Deal watchlist"
          description="Save offers, organize groceries and check off your shop."
          icon="bookmark"
        />
        <div className="watch-heading-actions">
          {list.entries.length > 0 && (
            <Link className="btn" href={browseTo}>
              <Icon name="browse" /> Browse flyers
            </Link>
          )}
          <div className="watch-check-action">
            <Button
              disabled={loading || !list.entries.length}
              onClick={() => setRevision((v) => v + 1)}
            >
              <Icon name="refresh" />
              {loading ? "Checking prices…" : "Check prices"}
            </Button>
            <InfoTip label="What Check prices does">
              Checks flyer data already available, including your edits, for
              current prices and matching offers. Download new flyers in Flyers
              &amp; analysis → Fetch Flyers. Your list and checkmarks stay
              saved.
            </InfoTip>
          </div>
          <Button
            variant="danger"
            disabled={!totalEntries || !!storageError}
            onClick={() => {
              if (
                !window.confirm(
                  `Clear all grocery lists?\n\nRemove all ${totalEntries} ${totalEntries === 1 ? "grocery" : "groceries"} across every group, including checked-off items? Your group names will be kept. This cannot be undone.`,
                )
              )
                return;
              if (
                change(
                  (p) => ({
                    ...p,
                    lists: p.lists.map((group) => ({ ...group, entries: [] })),
                  }),
                  "All grocery lists cleared. Your groups are ready to reuse.",
                )
              ) {
                setUndo(null);
                setNeed("");
              }
            }}
          >
            Clear all lists
          </Button>
        </div>
      </div>
      <ShoppingListShare state={state} />
      {storageError && (
        <p className="notice" role="alert">
          {storageError}
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error} Your saved items are safe. Prices below are unverified.{" "}
          <button
            className="link-btn"
            onClick={() => setRevision((v) => v + 1)}
          >
            Retry
          </button>
        </p>
      )}
      <p role="status" className="watch-feedback">
        {message ||
          (loading
            ? "Looking for current offers…"
            : error
              ? ""
              : list.entries.length
                ? "Prices checked against loaded flyers."
                : "")}
      </p>
      <div className="watch-layout">
        <aside className="watch-groups" aria-label="Watchlist groups">
          <h2>
            Groups{" "}
            <InfoTip label="About watchlist groups">
              Organize groceries into groups when saving or moving an item.
              Deleting a group moves its items to the first remaining group.
            </InfoTip>
          </h2>
          <div className="watch-group-list">
            {state.lists.map((l) => (
              <ToggleButton
                key={l.id}
                className="watch-group"
                aria-pressed={l.id === list.id}
                onClick={() => {
                  if (change((p) => ({ ...p, activeList: l.id }))) {
                    setNeed("");
                  }
                }}
              >
                <span>{l.name}</span>
                <span>{l.entries.length}</span>
              </ToggleButton>
            ))}
          </div>
          <details className="watch-new-group">
            <summary className="btn disclosure-trigger">
              <DisclosureTitle>New group</DisclosureTitle>
            </summary>
            <form
              className="watch-add"
              onSubmit={(e) => {
                e.preventDefault();
                if (!groupName.trim()) return;
                const id = newId();
                if (
                  change((p) => ({
                    ...p,
                    activeList: id,
                    lists: [
                      ...p.lists,
                      {
                        id,
                        name: groupName.trim(),
                        shoppingDay: "",
                        entries: [],
                      },
                    ],
                  }))
                ) {
                  setGroupName("");
                  setNeed("");
                  e.currentTarget.closest("details")?.removeAttribute("open");
                }
              }}
            >
              <input
                aria-label="New group name"
                placeholder="New group"
                maxLength={100}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
              />
              <Button disabled={!groupName.trim() || state.lists.length >= 20}>
                Add
              </Button>
            </form>
          </details>
          <details key={`group:${list.id}`} className="watch-manage">
            <summary className="btn disclosure-trigger">
              <DisclosureTitle>Group settings</DisclosureTitle>
            </summary>
            <div className="watch-manage__body">
              <AutosaveName
                key={list.id}
                value={list.name}
                onSave={(name) =>
                  change((p) => ({
                    ...p,
                    lists: p.lists.map((l) =>
                      l.id === list.id ? { ...l, name } : l,
                    ),
                  }))
                }
              />
              <div className="watch-manage__actions">
                <Button
                  disabled={state.lists.indexOf(list) === 0}
                  onClick={() =>
                    change((p) => {
                      const lists = [...p.lists],
                        i = lists.findIndex((l) => l.id === list.id);
                      [lists[i - 1], lists[i]] = [lists[i], lists[i - 1]];
                      return { ...p, lists };
                    })
                  }
                >
                  Move group up
                </Button>
                <Button
                  variant="danger"
                  className="watch-delete-group"
                  disabled={state.lists.length < 2}
                  onClick={() => {
                    const destination = state.lists.find(
                      (group) => group.id !== list.id,
                    );
                    if (
                      !destination ||
                      !window.confirm(
                        `Delete “${list.name}”?\n\n${list.entries.length ? `Its ${list.entries.length} ${list.entries.length === 1 ? "item will" : "items will"} move to “${destination.name}”. No items will be deleted.` : "This removes the empty group."}`,
                      )
                    )
                      return;
                    if (
                      change(
                        (p) => deleteGroup(p, list.id),
                        "Group removed; its items moved to the first remaining group.",
                      )
                    ) {
                      setNeed("");
                    }
                  }}
                >
                  Delete group, keep items
                </Button>
                <Button
                  disabled={!completed}
                  onClick={() =>
                    change((p) => ({
                      ...p,
                      lists: p.lists.map((l) =>
                        l.id === list.id
                          ? {
                              ...l,
                              entries: l.entries.map((e) => ({
                                ...e,
                                checked: false,
                              })),
                            }
                          : l,
                      ),
                    }))
                  }
                >
                  Uncheck all
                </Button>
              </div>
              <p className="watch-help">
                Deleting a group moves its groceries to the first remaining
                group.
              </p>
            </div>
          </details>
        </aside>
        <section className="watch-content" aria-label={list.name}>
          <div className="watch-list-setup">
            <div className="watch-group-heading">
              <div>
                <h2>{list.name}</h2>
                <p>
                  {list.entries.length - completed} to get · {completed}{" "}
                  completed
                </p>
                {list.entries.length > 0 && (
                  <progress
                    className="watch-progress"
                    value={completed}
                    max={list.entries.length}
                    aria-label={`Shopping progress for ${list.name}`}
                  />
                )}
              </div>
            </div>
            <FlyerItemSearch
              key={list.id}
              label="Add a grocery"
              showLabel
              placeholder="Search or add a grocery…"
              value={need}
              onChange={setNeed}
              context={searchContext}
              buttonLabel="Add item"
              className="watch-grocery-search"
              savedIds={list.entries.flatMap((e) =>
                e.deal ? [e.deal.item_id] : [],
              )}
              onSelect={(item) => {
                const exists = list.entries.some(
                  (e) => e.deal?.item_id === item.item_id,
                );
                if (
                  change(
                    (p) => saveToGroup(p, item, list.id),
                    exists
                      ? `${item.name} is already in ${list.name}.`
                      : `Added ${item.name} to ${list.name}.`,
                  )
                ) {
                  setNeed("");
                }
              }}
              onSubmit={(name) => {
                if (!name) return;
                if (
                  change((p) => ({
                    ...p,
                    lists: p.lists.map((l) =>
                      l.id === list.id
                        ? {
                            ...l,
                            entries: [
                              ...l.entries,
                              {
                                id: newId(),
                                name,
                                query: name,
                                checked: false,
                                amount: 1,
                                unit: "offer",
                                deal: null,
                              },
                            ],
                          }
                        : l,
                    ),
                  }))
                ) {
                  setNeed("");
                }
              }}
            />
          </div>

          {undo && (
            <p className="cart-undo" role="status">
              Removed {undo.entry.name}.{" "}
              <button
                className="link-btn"
                onClick={() => {
                  if (
                    change((p) => ({
                      ...p,
                      lists: p.lists.map((l) =>
                        l.id ===
                        (p.lists.some((g) => g.id === undo.group)
                          ? undo.group
                          : p.activeList)
                          ? { ...l, entries: [...l.entries, undo.entry] }
                          : l,
                      ),
                    }))
                  )
                    setUndo(null);
                }}
              >
                Undo
              </button>
            </p>
          )}
          {!list.entries.length && (
            <div className="cart-empty">
              <Illustration name="watchlist" loading="eager" />
              <h2>No groceries in this group yet</h2>
              <p>
                Save flyer offers or add groceries above to start your list.
              </p>
              <Link className="btn btn--primary" href={browseTo}>
                Browse flyers
              </Link>
            </div>
          )}
          <ul className="watch-items" aria-label="Groceries in this group">
            {list.entries.map((entry) => {
              const original = entry.deal;
              const candidates = (results[entry.id]?.items ?? []).filter((i) =>
                activeOffer(i),
              );
              const exact = original
                ? candidates
                    .filter((i) => sameProduct(original, i))
                    .sort((a, b) =>
                      (b.valid_from ?? "").localeCompare(a.valid_from ?? ""),
                    )
                : [];
              const latest = exact[0];
              const source = original
                ? saved.find((i) => i.item_id === original.item_id)
                : undefined;
              const current =
                source &&
                original &&
                sameSavedOffer(original, source) &&
                candidates.some((i) => containsOffer(i, source.item_id)) &&
                activeOffer(source)
                  ? source
                  : latest;
              const item =
                current ??
                (source && original && sameSavedOffer(original, source)
                  ? source
                  : original);
              const verified = !loading && !error;
              const status = !original
                ? "Not linked to a deal"
                : !verified
                  ? "Availability unverified"
                  : current
                    ? current.item_id !== original.item_id
                      ? "Matching product · new flyer"
                      : "Active deal"
                    : original.valid_to &&
                        Date.parse(original.valid_to) < Date.now()
                      ? "Expired deal · kept in watchlist"
                      : original.valid_from &&
                          Date.parse(original.valid_from) > Date.now()
                        ? "Upcoming deal"
                        : "No current local deal";
              return (
                <WatchlistItem
                  key={`${list.id}:${entry.id}`}
                  entry={entry}
                  item={item}
                  current={!!current}
                  status={status}
                  verified={verified}
                  groups={state.lists}
                  groupId={list.id}
                  candidates={candidates}
                  truncated={results[entry.id]?.truncated ?? false}
                  itemHref={itemHref}
                  onEdit={(patch) => edit(entry.id, patch)}
                  onMove={(target) =>
                    change((p) => ({
                      ...p,
                      lists: p.lists.map((l) =>
                        l.id === list.id
                          ? {
                              ...l,
                              entries: l.entries.filter(
                                (e) => e.id !== entry.id,
                              ),
                            }
                          : l.id === target
                            ? { ...l, entries: [...l.entries, entry] }
                            : l,
                      ),
                    }))
                  }
                  onRemove={() => {
                    if (
                      change((p) => ({
                        ...p,
                        lists: p.lists.map((l) =>
                          l.id === list.id
                            ? {
                                ...l,
                                entries: l.entries.filter(
                                  (e) => e.id !== entry.id,
                                ),
                              }
                            : l,
                        ),
                      }))
                    ) {
                      setUndo({ entry, group: list.id });
                    }
                  }}
                />
              );
            })}
          </ul>
          <p className="watch-help">
            Retailer conditions may apply. Check offer dates before shopping.
          </p>
        </section>
      </div>
    </main>
  );
}
