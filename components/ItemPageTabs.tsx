"use client";

import { useEffect, useState, type ReactNode } from "react";
import { itemEditorTab } from "./ItemEditor";

const tabs = [
  { id: "overview", label: "Overview" },
  { id: "analysis", label: "AI analysis" },
  { id: "history", label: "Change history" },
] as const;
type Tab = (typeof tabs)[number]["id"];
export const CLARIFY_HASH = "#clarify-product";

export function ItemClarifyLink() {
  return (
    <a
      className="btn item-clarify-link"
      href={CLARIFY_HASH}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        const oldURL = location.href;
        history.replaceState(null, "", CLARIFY_HASH);
        window.dispatchEvent(
          new HashChangeEvent("hashchange", { oldURL, newURL: location.href }),
        );
      }}
    >
      Clarify this product
    </a>
  );
}

export default function ItemPageTabs({
  initialTab,
  header,
  overview,
  analysis,
  history: changeHistory,
}: {
  initialTab?: string;
  header: ReactNode;
  overview: ReactNode;
  analysis: ReactNode;
  history: ReactNode;
}) {
  const [active, setActive] = useState<Tab>(
    initialTab === "analysis" || initialTab === "history"
      ? initialTab
      : "overview",
  );
  const [visitedAnalysis, setVisitedAnalysis] = useState(
    initialTab === "analysis",
  );

  useEffect(() => {
    if (active === "analysis") setVisitedAnalysis(true);
  }, [active]);

  useEffect(() => {
    function readLocation() {
      const url = new URL(location.href);
      const tab = url.searchParams.get("tab");
      if (url.hash === "#extraction-history" || url.hash === CLARIFY_HASH)
        setActive("analysis");
      else if (itemEditorTab(url.hash)) {
        if (tab) {
          url.searchParams.delete("tab");
          window.history.replaceState(null, "", url);
        }
        setActive("overview");
      } else
        setActive(tab === "analysis" || tab === "history" ? tab : "overview");
    }
    readLocation();
    window.addEventListener("hashchange", readLocation);
    window.addEventListener("popstate", readLocation);
    return () => {
      window.removeEventListener("hashchange", readLocation);
      window.removeEventListener("popstate", readLocation);
    };
  }, []);

  function select(tab: Tab) {
    const oldURL = location.href;
    const url = new URL(location.href);
    if (tab === "overview") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    const hadHash = !!url.hash;
    url.hash = "";
    window.history.replaceState(null, "", url);
    setActive(tab);
    if (hadHash)
      window.dispatchEvent(
        new HashChangeEvent("hashchange", {
          oldURL,
          newURL: url.href,
        }),
      );
  }

  return (
    <div className="item-workspace" data-tab={active}>
      {header}
      <div className="offer-tabs" role="tablist" aria-label="Flyer item">
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            id={`offer-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-controls={`offer-panel-${tab.id}`}
            aria-selected={active === tab.id}
            tabIndex={active === tab.id ? 0 : -1}
            onClick={() => select(tab.id)}
            onKeyDown={(event) => {
              let next: number;
              if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
              else if (event.key === "ArrowLeft")
                next = (index + tabs.length - 1) % tabs.length;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = tabs.length - 1;
              else return;
              event.preventDefault();
              document.getElementById(`offer-tab-${tabs[next].id}`)?.focus();
              select(tabs[next].id);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map(({ id }) => (
        <div
          className="offer-panel"
          key={id}
          id={`offer-panel-${id}`}
          role="tabpanel"
          aria-labelledby={`offer-tab-${id}`}
          hidden={active !== id}
        >
          {id === "overview"
            ? overview
            : id === "analysis"
              ? active === id || visitedAnalysis
                ? analysis
                : null
              : active === id
                ? changeHistory
                : null}
        </div>
      ))}
    </div>
  );
}
