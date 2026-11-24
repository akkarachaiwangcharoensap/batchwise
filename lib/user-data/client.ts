import {
  isUserKey,
  USER_DATA_EVENT,
  FILTERS_KEY,
  type ItemEditScope,
  type UserChange,
  type UserRecord,
  type UserSnapshot,
} from "./contract";

export interface UserDataStatus {
  feedbackPending?: boolean;
  ready: boolean;
  pending: boolean;
  error: string;
  conflict: boolean;
}
const INITIAL: UserDataStatus = {
  ready: false,
  pending: false,
  error: "",
  conflict: false,
};
let status = INITIAL;
let records = new Map<string, UserRecord>();
const pending = new Map<string, Pick<UserChange, "value" | "itemEdit">>();
const listeners = new Set<() => void>();
let initialization: Promise<void> | undefined;
let saving: Promise<void> | undefined;
let refreshing: Promise<void> | undefined;
let channel: BroadcastChannel | undefined;

export function userDataStatus(): UserDataStatus {
  return status;
}
export function serverUserDataStatus(): UserDataStatus {
  return INITIAL;
}
export function subscribeUserData(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function notify(patch: Partial<UserDataStatus> = {}) {
  status = {
    ...status,
    ...patch,
    pending: pending.size > 0,
    feedbackPending: [...pending.keys()].some((key) => key !== FILTERS_KEY),
  };
  listeners.forEach((fn) => fn());
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(USER_DATA_EVENT));
    window.dispatchEvent(new Event("flyer:benchmark-choice"));
  }
}
export function readUserValue(key: string): string | null {
  return pending.has(key)
    ? pending.get(key)!.value
    : (records.get(key)?.value ?? null);
}
/** Filter/watchlist saves and status notifications are not reference changes. */
export function comparisonInputSignature(): string {
  return JSON.stringify(
    [...new Set([...records.keys(), ...pending.keys()])]
      .filter(
        (key) =>
          key.startsWith("flyer:benchmark-choice:v1:") ||
          key === "flyer:custom-references:v1",
      )
      .sort()
      .map((key) => [key, readUserValue(key)]),
  );
}
export function writeUserValue(
  key: string,
  value: string | null,
  itemEdit?: ItemEditScope,
): boolean {
  if (!status.ready || status.conflict || !isUserKey(key)) return false;
  if (readUserValue(key) === value) return true;
  pending.set(key, { value, itemEdit });
  notify();
  void flushUserData();
  return true;
}
async function request(
  method = "GET",
  changes?: UserChange[],
): Promise<UserSnapshot> {
  const response = await fetch("/api/user-data", {
    method,
    cache: "no-store",
    credentials: "same-origin",
    ...(changes
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ changes }),
        }
      : {}),
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.json();
  if (!response.ok) {
    const error = new Error(body.error || "Could not save personal data.");
    Object.assign(error, { conflict: response.status === 409 });
    throw error;
  }
  if (
    !body ||
    !Array.isArray(body.records) ||
    typeof body.migrated !== "boolean"
  )
    throw new Error("Invalid saved-data response.");
  return body as UserSnapshot;
}
function accept(snapshot: UserSnapshot) {
  records = new Map(snapshot.records.map((r) => [r.key, r]));
}
/** Read only the old durable keys; search/cache/navigation are never uploaded. */
function legacyChanges(): UserRecord[] {
  const changes: UserRecord[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !isUserKey(key)) continue;
      const value = localStorage.getItem(key);
      if (value !== null) changes.push({ key, value, version: 0 });
    }
  } catch {
    /* Database persistence works when localStorage is disabled. */
  }
  return changes;
}
export function initializeUserData(): Promise<void> {
  if (status.ready) return Promise.resolve();
  if (initialization) return initialization;
  initialization = (async () => {
    try {
      let snapshot = await request();
      if (!snapshot.migrated) snapshot = await request("POST", legacyChanges());
      accept(snapshot);
      notify({ ready: true, error: "", conflict: false });
    } catch (error) {
      notify({
        error:
          error instanceof Error ? error.message : "Could not load saved data.",
      });
    } finally {
      initialization = undefined;
    }
  })();
  return initialization;
}
export async function skipLegacyImport(): Promise<void> {
  try {
    // Establish the cookie first if the original load failed before that step.
    await request();
    accept(await request("POST", []));
    notify({ ready: true, error: "", conflict: false });
  } catch (error) {
    notify({
      error:
        error instanceof Error
          ? error.message
          : "Could not load your database profile.",
    });
  }
}
export function flushUserData(): Promise<void> {
  if (saving) return saving;
  // Defer so the promise is assigned before the first synchronous failure.
  saving = Promise.resolve()
    .then(async () => {
      if (!status.ready || status.conflict) return;
      try {
        while (pending.size) {
          const batch = [...pending];
          const changes = batch.map(([key, edit]) => ({
            key,
            ...edit,
            version: records.get(key)?.version ?? 0,
          }));
          const snapshot = await request("PATCH", changes);
          accept(snapshot);
          for (const [key, edit] of batch)
            if (pending.get(key) === edit) pending.delete(key);
          notify({ error: "", conflict: false });
          if (
            batch.some(([key]) => key !== FILTERS_KEY) &&
            typeof window !== "undefined"
          ) {
            window.dispatchEvent(new Event("flyer:saved"));
          }
          channel?.postMessage("saved");
        }
      } catch (error) {
        notify({
          error:
            error instanceof Error
              ? error.message
              : "Changes have not been saved.",
          conflict: !!(error as { conflict?: boolean }).conflict,
        });
      }
    })
    .finally(() => {
      saving = undefined;
    });
  return saving;
}
export async function refreshUserData(): Promise<void> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    if (!status.ready) {
      await initializeUserData();
      return;
    }
    if (pending.size) {
      await flushUserData();
      return;
    }
    try {
      const snapshot = await request();
      // Do not change a revision underneath edits created during the request.
      if (!pending.size && !saving) {
        accept(snapshot);
        notify({ error: "", conflict: false });
      }
    } catch (error) {
      notify({
        error:
          error instanceof Error
            ? error.message
            : "Could not reload saved data.",
      });
    }
  })().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}
/** Explicit user action after a conflict. Failed reloads preserve unsaved edits. */
export async function loadSavedUserData(): Promise<void> {
  if (saving) await saving;
  try {
    const snapshot = await request();
    pending.clear();
    accept(snapshot);
    notify({ ready: true, error: "", conflict: false });
  } catch (error) {
    notify({
      error:
        error instanceof Error ? error.message : "Could not reload saved data.",
    });
  }
}
export function watchUserData(): () => void {
  const refresh = () => {
    void refreshUserData();
  };
  window.addEventListener("focus", refresh);
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel("flyer:user-data");
    channel.onmessage = refresh;
  }
  const timer = window.setInterval(refresh, 60000);
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (pending.size) {
      event.preventDefault();
      event.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", beforeUnload);
  return () => {
    window.removeEventListener("focus", refresh);
    window.removeEventListener("beforeunload", beforeUnload);
    window.clearInterval(timer);
    channel?.close();
    channel = undefined;
  };
}
export function downloadUserData(): void {
  const values = status.ready
    ? Object.fromEntries(
        [...new Set([...records.keys(), ...pending.keys()])].map((key) => [
          key,
          readUserValue(key),
        ]),
      )
    : Object.fromEntries(
        legacyChanges().map((record) => [record.key, record.value]),
      );
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ version: 1, values }, null, 2)], {
      type: "application/json",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "flyer-personal-data.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function restoreUserData(raw: string): number {
  if (!status.ready || status.conflict)
    throw new Error("Connect to your saved profile before restoring data.");
  if (raw.length > 8_000_000) throw new Error("The export file is too large.");
  const data = JSON.parse(raw);
  if (
    data?.version !== 1 ||
    !data.values ||
    typeof data.values !== "object" ||
    Array.isArray(data.values)
  )
    throw new Error("Choose a personal-data export from this app.");
  const entries = Object.entries(data.values);
  if (
    entries.length > 1000 ||
    entries.some(
      ([key, value]) =>
        !isUserKey(key) || !(value === null || typeof value === "string"),
    )
  )
    throw new Error("The export contains unsupported data.");
  for (const [key, value] of entries)
    pending.set(key, { value: value as string | null });
  notify();
  void flushUserData();
  return entries.length;
}
