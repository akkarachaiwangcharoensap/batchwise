"use client";
import { useSyncExternalStore } from "react";
import {
  EMPTY_PLAN,
  PLANNER_KEY,
  parsePlan,
  type PlannerState,
} from "./planner";
const EVENT = "flyer:planner-changed";
interface View {
  state: PlannerState;
  error: string;
}
const SERVER: View = { state: EMPTY_PLAN, error: "" };
let cachedRaw: string | null | undefined;
let cached: View = SERVER;
function read(): View {
  try {
    const raw = localStorage.getItem(PLANNER_KEY);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      try {
        cached = { state: raw ? parsePlan(raw) : EMPTY_PLAN, error: "" };
      } catch {
        cached = {
          state: EMPTY_PLAN,
          error:
            "Your saved watchlist could not be read. Saved data has not been overwritten.",
        };
      }
    }
    return cached;
  } catch {
    if (!cached.error)
      cached = {
        state: EMPTY_PLAN,
        error:
          "Browser storage is unavailable. Changes cannot be saved on this device.",
      };
    return cached;
  }
}
function subscribe(fn: () => void) {
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", fn);
  };
}
export function usePlanner() {
  return useSyncExternalStore(subscribe, read, () => SERVER);
}
export function updatePlanner(
  change: (p: PlannerState) => PlannerState,
): boolean {
  const view = read();
  if (view.error) return false;
  try {
    const next = change(view.state),
      raw = JSON.stringify(next);
    parsePlan(raw);
    localStorage.setItem(PLANNER_KEY, raw);
    cachedRaw = raw;
    cached = { state: next, error: "" };
    window.dispatchEvent(new Event(EVENT));
    return true;
  } catch {
    return false;
  }
}
export function exportPlan(): void {
  const raw = localStorage.getItem(PLANNER_KEY) ?? JSON.stringify(EMPTY_PLAN);
  const url = URL.createObjectURL(
    new Blob([raw], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "flyer-shopping-plan.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
