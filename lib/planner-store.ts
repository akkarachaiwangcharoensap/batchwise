"use client";
import { useSyncExternalStore } from "react";
import {
  EMPTY_PLAN,
  PLANNER_KEY,
  parsePlan,
  type PlannerState,
} from "./planner";
import {
  readUserValue,
  writeUserValue,
  userDataStatus,
  subscribeUserData,
} from "./user-data/client";
interface View {
  state: PlannerState;
  error: string;
}
const SERVER: View = {
  state: EMPTY_PLAN,
  error: "Loading your saved watchlist…",
};
let cachedRaw: string | null | undefined;
let cachedError: string | undefined;
let cached: View = SERVER;
function read(): View {
  const status = userDataStatus();
  const error = !status.ready
    ? "Your saved watchlist is unavailable. Retry loading your database profile."
    : status.conflict
      ? status.error
      : "";
  const raw = readUserValue(PLANNER_KEY);
  if (raw !== cachedRaw || error !== cachedError) {
    cachedRaw = raw;
    cachedError = error;
    try {
      cached = { state: raw ? parsePlan(raw) : EMPTY_PLAN, error };
    } catch {
      cached = {
        state: EMPTY_PLAN,
        error:
          "Your saved watchlist could not be read. Saved data has not been overwritten.",
      };
    }
  }
  return cached;
}
export function usePlanner() {
  return useSyncExternalStore(subscribeUserData, read, () => SERVER);
}
export function updatePlanner(
  change: (p: PlannerState) => PlannerState,
): boolean {
  const view = read();
  if (view.error) return false;
  try {
    const raw = JSON.stringify(change(view.state));
    parsePlan(raw);
    return writeUserValue(PLANNER_KEY, raw);
  } catch {
    return false;
  }
}
export function exportPlan(): void {
  const raw = readUserValue(PLANNER_KEY) ?? JSON.stringify(EMPTY_PLAN);
  const url = URL.createObjectURL(
    new Blob([raw], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "flyer-shopping-plan.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
